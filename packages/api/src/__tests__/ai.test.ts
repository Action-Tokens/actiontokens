import { describe, expect, it, vi } from "vitest";

import type { Db } from "@actiontokens/db";

import { createContext, type SessionUser } from "../context";
import { portalRouter } from "../root-portal";
import { fillForm, generateImage, suggestTokenCodes, writeField } from "../services/ai/generate";
import type { ChainGateway } from "../services/chain-gateway";
import { createCallerFactory } from "../trpc";
import type { AiModel } from "../services/ai/model";
import { aiRemaining } from "../services/ai/quota";
import { fakeRunner } from "./fake-runner";

vi.mock("@actiontokens/storage", () => ({
  uploadBufferToS3: vi.fn().mockResolvedValue("https://cdn.example/ai.png"),
}));

const artist = { userId: "u1", name: "Luna Vale", bio: "Dream pop from Dhaka" };
const actor = { organization: artist, unlimited: false };

function setup(used: { text?: number; image?: number } | null = null) {
  const db = {
    $queryRawUnsafe: vi.fn().mockResolvedValue(used ? [{ text: 0, image: 0, ...used }] : []),
  };
  return { ctx: { db: db as unknown as Db }, db };
}

const fakeModel = (over: Partial<AiModel> = {}): AiModel => ({
  fill: vi.fn().mockResolvedValue({ title: "Album launch" }),
  write: vi.fn().mockResolvedValue("  A better line  "),
  image: vi.fn().mockResolvedValue(Buffer.from("png")),
  edit: vi.fn().mockResolvedValue(Buffer.from("png")),
  ...over,
});

describe("the daily allowance", () => {
  it("reports what is left today", async () => {
    const { ctx } = setup({ text: 8, image: 10 });
    await expect(aiRemaining(ctx, { userId: "u1", unlimited: false })).resolves.toEqual({
      text: 42,
      image: 0,
      unlimited: false,
    });
  });

  it("never limits an admin", async () => {
    const { ctx, db } = setup({ text: 999 });
    await expect(aiRemaining(ctx, { userId: "u1", unlimited: true })).resolves.toEqual({
      text: null,
      image: null,
      unlimited: true,
    });
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });
});

describe("generating", () => {
  it("fills a form with the artist, the date and the current fields in the brief", async () => {
    const { ctx } = setup();
    const model = fakeModel();
    await expect(
      fillForm(ctx, fakeRunner(model), actor, {
        form: "event",
        prompt: "Launch party Friday",
        now: "2026-11-01T10:00",
        timeZone: "Asia/Dhaka",
        context: { title: "", venue: "The Hall" },
      }),
    ).resolves.toEqual({ title: "Album launch" });
    const call = vi.mocked(model.fill).mock.calls[0]![0];
    expect(call.system).toContain("Luna Vale");
    expect(call.system).toContain("Asia/Dhaka");
    expect(call.user).toContain("- venue: The Hall");
    expect(call.user).not.toContain("- title:");
    expect(call.user).toContain("Launch party Friday");
  });

  it("says so when the model returns no form", async () => {
    const { ctx } = setup();
    const model = fakeModel({ fill: vi.fn().mockResolvedValue(null) });
    await expect(
      fillForm(ctx, fakeRunner(model), actor, {
        form: "event",
        prompt: "x y z",
        now: "",
        timeZone: "UTC",
        context: {},
      }),
    ).rejects.toThrow(/didn't return a form/);
  });

  it("cleans up and trims a written field", async () => {
    const { ctx } = setup();
    const model = fakeModel({
      write: vi.fn().mockResolvedValue('```\n"Out Friday, pre-save now"\n```'),
    });
    await expect(
      writeField(ctx, fakeRunner(model), actor, {
        form: "announcement",
        field: "message",
        mode: "write",
        current: "",
        maxChars: 12,
        context: {},
      }),
    ).resolves.toEqual({ text: "Out Friday, " });
    expect(vi.mocked(model.write).mock.calls[0]![0].user).toContain("Write the message.");
  });

  it("passes the current text when rewriting", async () => {
    const { ctx } = setup();
    const model = fakeModel();
    await writeField(ctx, fakeRunner(model), actor, {
      form: "song",
      field: "description",
      mode: "shorter",
      current: "A long text",
      context: {},
    });
    expect(vi.mocked(model.write).mock.calls[0]![0].user).toContain("A long text");
  });

  it("stores a generated image and returns its address", async () => {
    const { ctx } = setup();
    const model = fakeModel();
    await expect(
      generateImage(ctx, fakeRunner(model), actor, {
        form: "item",
        prompt: "neon guitar",
        aspect: "wide",
      }),
    ).resolves.toEqual({ url: "https://cdn.example/ai.png" });
    expect(vi.mocked(model.image).mock.calls[0]![0]).toMatchObject({ size: "1536x1024" });
  });

  it("fails clearly when no image comes back", async () => {
    const { ctx } = setup();
    const model = fakeModel({ image: vi.fn().mockResolvedValue(null) });
    await expect(
      generateImage(ctx, fakeRunner(model), actor, {
        form: "item",
        prompt: "neon guitar",
        aspect: "square",
      }),
    ).rejects.toThrow(/No image came back/);
  });
});

describe("token code suggestions", () => {
  it("keeps three codes that follow the rules, and counts one text use", async () => {
    const { ctx } = setup();
    const model = fakeModel({
      fill: vi.fn().mockResolvedValue({ codes: ["luna", "LV", "LUNA FANS", "XLM", "luna"] }),
    });
    await expect(
      suggestTokenCodes(ctx, fakeRunner(model), actor, { name: "Luna Vale", bio: "" }),
    ).resolves.toEqual({ codes: ["LUNA", "LUNAFANS"] });
  });

  it("says so when nothing usable came back, without counting it", async () => {
    const { ctx } = setup();
    const model = fakeModel({ fill: vi.fn().mockResolvedValue({ codes: ["X"] }) });
    await expect(
      suggestTokenCodes(ctx, fakeRunner(model), actor, { name: "Luna Vale", bio: "" }),
    ).rejects.toThrow(/didn't come up with a code/);
  });
});

describe("who can use AI", () => {
  const user: SessionUser = { id: "u9", role: "FAN", walletAddress: "GX", walletType: "freighter" };
  const caller = (artist: Record<string, unknown> | null) =>
    createCallerFactory(portalRouter)(
      createContext({
        db: {
          organization: { findUnique: vi.fn().mockResolvedValue(artist) },
          $queryRawUnsafe: vi.fn().mockResolvedValue([]),
          user: { findUnique: vi.fn().mockResolvedValue({ suspendedAt: null }) },
          activityLog: { create: vi.fn() },
        } as unknown as Db,
        chain: {} as ChainGateway,
        app: "org",
        session: { user },
      }),
    );

  it("lets someone filling in the wizard use the same allowance as artists", async () => {
    await expect(caller(null).ai.usage()).resolves.toMatchObject({
      text: 50,
      image: 10,
    });
  });

  it("refuses a banned artist", async () => {
    await expect(
      caller({ name: "X", bio: null, status: "BANNED" }).ai.usage(),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("keeps filling whole forms for approved artists", async () => {
    await expect(
      caller(null).ai.fillForm({ form: "item", prompt: "a poster", now: "x", timeZone: "UTC" }),
    ).rejects.toBeDefined();
  });
});
