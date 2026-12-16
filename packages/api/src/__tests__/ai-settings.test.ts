import { describe, expect, it, vi } from "vitest";

import type { Db } from "@actiontokens/db";

import { createContext, type SessionUser } from "../context";
import { portalRouter } from "../root-portal";
import type { ChainGateway } from "../services/chain-gateway";
import { createCallerFactory } from "../trpc";

const user = (role: SessionUser["role"]): SessionUser => ({
  id: role === "ADMIN" ? "admin1" : "u1",
  role,
  walletAddress: "GX",
  walletType: "freighter",
});

function setup(role: SessionUser["role"]) {
  const db = {
    user: {
      findUnique: vi.fn().mockResolvedValue({ suspendedAt: null }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    activityLog: { create: vi.fn() },
    aiCall: {
      aggregate: vi.fn().mockResolvedValue({ _count: 0, _sum: {} }),
      groupBy: vi.fn().mockResolvedValue([]),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
    $queryRaw: vi.fn().mockResolvedValue([]),
    $queryRawUnsafe: vi.fn().mockResolvedValue([]),
    $executeRawUnsafe: vi.fn().mockResolvedValue(1),
  };
  const caller = createCallerFactory(portalRouter)(
    createContext({
      db: db as unknown as Db,
      chain: {} as ChainGateway,
      app: "org",
      session: { user: user(role) },
    }),
  );
  return { caller, db };
}

describe("AI settings access", () => {
  it("shows a person their own usage, filtered to them", async () => {
    const { caller, db } = setup("FAN");
    await caller.aiSettings.usage({});
    expect(db.aiCall.aggregate.mock.calls[0]![0].where).toMatchObject({ userId: "u1" });
  });

  it("refuses to show one person another's usage or history", async () => {
    const { caller } = setup("FAN");
    await expect(caller.aiSettings.usage({ userId: "u2" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller.aiSettings.history({ userId: "all" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(caller.aiSettings.people({})).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets an admin look at everyone, or one person", async () => {
    const { caller, db } = setup("ADMIN");
    await caller.aiSettings.report({ userId: "all" });
    expect(db.aiCall.aggregate.mock.calls[0]![0].where).toEqual({});
    await caller.aiSettings.history({ userId: "u2" });
    expect(db.aiCall.findMany.mock.calls[0]![0].where).toMatchObject({ userId: "u2" });
    await expect(caller.aiSettings.people({})).resolves.toEqual([]);
  });

  it("only lets people pick models their provider serves", async () => {
    const { caller } = setup("FAN");
    await expect(
      caller.aiSettings.setChoice({ slot: "video", provider: "openai", model: "x" }),
    ).rejects.toThrow(/can't do this kind of work/);
    await expect(
      caller.aiSettings.setChoice({ slot: "text", provider: "openai", model: "made-up" }),
    ).rejects.toThrow(/isn't offered/);
    await expect(
      caller.aiSettings.setChoice({ slot: "text", provider: "openai", model: "gpt-4o-mini" }),
    ).resolves.toMatchObject({ model: "gpt-4o-mini" });
  });

  it("needs a signed-in person", async () => {
    const caller = createCallerFactory(portalRouter)(
      createContext({
        db: {} as Db,
        chain: {} as ChainGateway,
        app: "org",
        session: null,
      }),
    );
    await expect(caller.aiSettings.overview()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("aiSettings.callCost (the cost under an AI answer)", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    provider: "openai",
    model: "gpt-4o-mini",
    keySource: "platform",
    isFree: true,
    status: "ok",
    costMicroUsd: 1_200,
    inputTokens: 800,
    outputTokens: 100,
    images: 0,
    ...over,
  });

  it("adds up the person's calls since they asked, for the given operations", async () => {
    const { caller, db } = setup("FAN");
    db.aiCall.findMany.mockResolvedValue([row(), row({ costMicroUsd: 300, outputTokens: 50 })]);
    const since = new Date("2026-12-16T10:00:00Z");
    const c = await caller.aiSettings.callCost({ since, operations: ["ai.fill"] });
    const where = db.aiCall.findMany.mock.calls[0]![0].where;
    expect(where).toMatchObject({ userId: "u1", operation: { in: ["ai.fill"] } });
    expect(where.createdAt.gte.getTime()).toBe(since.getTime() - 5_000);
    expect(c).toMatchObject({
      calls: 2,
      costMicroUsd: 1_500,
      usd: 0.0015,
      credits: 1.5,
      inputTokens: 1_600,
      outputTokens: 150,
      models: ["gpt-4o-mini"],
      keySource: "platform",
      free: true,
      unpriced: false,
    });
  });

  it("looks a job up by its id (or several), only among the person's own calls", async () => {
    const { caller, db } = setup("FAN");
    await caller.aiSettings.callCost({ since: new Date(0), jobIds: ["j1", "j2"] });
    expect(db.aiCall.findMany.mock.calls[0]![0].where).toEqual({
      userId: "u1",
      jobId: { in: ["j1", "j2"] },
    });
    await caller.aiSettings.callCost({ since: new Date(0), generationId: "g1" });
    expect(db.aiCall.findMany.mock.calls[1]![0].where).toEqual({
      userId: "u1",
      generationId: "g1",
    });
  });

  it("lets an admin see a job logged to someone else (the event finder)", async () => {
    const { caller, db } = setup("ADMIN");
    await caller.aiSettings.callCost({ since: new Date(0), jobId: "j9" });
    expect(db.aiCall.findMany.mock.calls[0]![0].where).toEqual({ jobId: "j9" });
  });

  it("flags own-key, mixed and unpriced calls", async () => {
    const { caller, db } = setup("FAN");
    db.aiCall.findMany.mockResolvedValue([
      row({ keySource: "user", isFree: false, costMicroUsd: 0, model: "gpt-x" }),
      row(),
    ]);
    const c = await caller.aiSettings.callCost({ since: new Date() });
    expect(c).toMatchObject({ keySource: "mixed", free: false, unpriced: true });
  });

  it("is empty when nothing was logged", async () => {
    const { caller } = setup("FAN");
    const c = await caller.aiSettings.callCost({ since: new Date() });
    expect(c).toMatchObject({ calls: 0, costMicroUsd: 0, keySource: "platform", free: false });
  });
});
