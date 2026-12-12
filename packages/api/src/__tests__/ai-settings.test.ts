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
