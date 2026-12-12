import { beforeEach, describe, expect, it, vi } from "vitest";

import { ErrorCodes, isAppError } from "@actiontokens/errors";

import type { StoredKey } from "./keys";

// Keys and free uses live in the database; here they're plain state.
const state = vi.hoisted(() => ({
  keys: [] as StoredKey[],
  freeLeft: 1,
  marked: [] as { provider: string; status: string }[],
  refunds: 0,
  budgetUsedUp: false,
}));
vi.mock("./keys", async (orig) => ({
  ...(await orig<typeof import("./keys")>()),
  listKeys: vi.fn(async () => state.keys),
  listChoices: vi.fn(async () => []),
  readKey: vi.fn(async (_db: unknown, _owner: string, provider: string) => `${provider}-user-key`),
  keyWorked: vi.fn(async () => undefined),
  markKey: vi.fn(async (_db: unknown, _owner: string, provider: string, status: string) => {
    state.marked.push({ provider, status });
  }),
}));
vi.mock("./quota", async (orig) => ({
  ...(await orig<typeof import("./quota")>()),
  reserveFreeUse: vi.fn(async () => {
    if (state.freeLeft <= 0) return false;
    state.freeLeft--;
    return true;
  }),
  refundFreeUse: vi.fn(async () => {
    state.refunds++;
    state.freeLeft++;
  }),
  freeBudgetUsedUp: vi.fn(async () => state.budgetUsedUp),
}));
vi.mock("./usage", async (orig) => ({
  ...(await orig<typeof import("./usage")>()),
  recordAiUsage: vi.fn(async () => undefined),
}));

const { routeForJob, runAi } = await import("./run");

const db = {} as never;
const person = { userId: "USER", isAdmin: false, slot: "text" as const, operation: "ai.text" };
const key = (provider: "openai" | "gemini", status: StoredKey["status"] = "ok"): StoredKey =>
  ({ provider, last4: "abcd", status, checkedAt: new Date() }) as StoredKey;

beforeEach(() => {
  process.env.OPENAI_API_KEY = "platform-openai";
  state.keys = [];
  state.freeLeft = 1;
  state.marked = [];
  state.refunds = 0;
  state.budgetUsedUp = false;
  process.env.GEMINI_API_KEY = "platform-gemini";
});

describe("which key an AI call uses", () => {
  it("uses the person's own key first, without touching the free uses", async () => {
    state.keys = [key("gemini")];
    const used = await runAi(db, person, async (ai) => `${ai.source}:${ai.apiKey}`);
    expect(used).toBe("user:gemini-user-key");
    expect(state.freeLeft).toBe(1);
  });

  it("uses a free use on the platform's key when the person has no key", async () => {
    const used = await runAi(db, person, async (ai) => `${ai.source}:${ai.apiKey}`);
    expect(used).toBe("platform:platform-openai");
    expect(state.freeLeft).toBe(0);
  });

  it("moves to a free use when the person's key is out of credits, and marks the key", async () => {
    state.keys = [key("openai")];
    const used = await runAi(db, person, async (ai) => {
      if (ai.source === "user")
        throw Object.assign(new Error("You exceeded your current quota"), { status: 429 });
      return ai.source;
    });
    expect(used).toBe("platform");
    expect(state.marked).toEqual([{ provider: "openai", status: "no_credits" }]);
  });

  it("says where to add a key once the free uses are gone", async () => {
    state.freeLeft = 0;
    const err = await runAi(db, person, async () => "never").catch((e: unknown) => e);
    expect(isAppError(err) && err.code).toBe(ErrorCodes.AI_LIMIT_REACHED);
    expect((err as Error).message).toContain("AI & credits page");
  });

  it("gives the free use back when the call fails", async () => {
    await expect(
      runAi(db, person, async () => {
        throw new Error("model timed out");
      }),
    ).rejects.toThrow();
    expect(state.refunds).toBe(1);
    expect(state.freeLeft).toBe(1);
  });

  it("doesn't fall back for errors that aren't about the key", async () => {
    state.keys = [key("openai")];
    const work = vi.fn(async () => {
      throw new Error("model timed out");
    });
    await expect(runAi(db, person, work)).rejects.toThrow();
    expect(work).toHaveBeenCalledTimes(1);
    expect(state.freeLeft).toBe(1);
  });

  it("skips a key that failed recently", async () => {
    state.keys = [key("openai", "invalid")];
    const used = await runAi(db, person, async (ai) => ai.source);
    expect(used).toBe("platform");
  });

  it("admins use the platform's key with no limit", async () => {
    state.freeLeft = 0;
    const used = await runAi(db, { ...person, isAdmin: true }, async (ai) => ai.source);
    expect(used).toBe("platform");
  });
});

describe("free music and video", () => {
  const video = { ...person, slot: "video" as const, operation: "studio.video" };

  it("needs a verified email on the free allowance", async () => {
    const err = await runAi(db, video, async () => "never").catch((e: unknown) => e);
    expect(isAppError(err) && err.code).toBe(ErrorCodes.AI_LIMIT_REACHED);
    expect((err as Error).message).toContain("Verify your email");
    expect(state.freeLeft).toBe(1);
  });

  it("runs for a verified person on Gemini, using a free use", async () => {
    const used = await runAi(db, { ...video, verified: true }, async (ai) => ai.provider);
    expect(used).toBe("gemini");
    expect(state.freeLeft).toBe(0);
  });

  it("stops for everyone once the day's free budget is spent", async () => {
    state.budgetUsedUp = true;
    const err = await runAi(db, { ...video, verified: true }, async () => "never").catch(
      (e: unknown) => e,
    );
    expect((err as Error).message).toContain("paused for today");
    expect(state.freeLeft).toBe(1);
  });

  it("doesn't pause plain text when the budget is spent", async () => {
    state.budgetUsedUp = true;
    expect(await runAi(db, person, async (ai) => ai.source)).toBe("platform");
  });

  it("gives a person's own Gemini key first, with no free use", async () => {
    state.keys = [key("gemini")];
    const used = await runAi(db, video, async (ai) => ai.source);
    expect(used).toBe("user");
    expect(state.freeLeft).toBe(1);
  });
});

describe("routing a job", () => {
  const music = {
    ...person,
    slot: "music" as const,
    operation: "studio.music",
    provider: "gemini" as const,
    model: "lyria-3-clip-preview",
    verified: true,
  };

  it("is billed to the free allowance while there is one, then to coins when asked", async () => {
    const first = await routeForJob(db, music, { allowCoins: true });
    expect(first).toMatchObject({
      billing: "free",
      provider: "gemini",
      model: "lyria-3-clip-preview",
    });
    const second = await routeForJob(db, music, { allowCoins: true });
    expect(second).toMatchObject({ billing: "coins", source: "platform" });
    expect(state.freeLeft).toBe(0);
  });

  it("refuses with the limit error when coins aren't an option", async () => {
    state.freeLeft = 0;
    await expect(routeForJob(db, music)).rejects.toMatchObject({
      code: ErrorCodes.AI_LIMIT_REACHED,
    });
  });

  it("uses the person's own key with no free use and no coins", async () => {
    state.keys = [key("gemini")];
    expect(await routeForJob(db, music, { allowCoins: true })).toMatchObject({
      billing: "user",
      source: "user",
    });
    expect(state.freeLeft).toBe(1);
  });

  it("admins run on the platform's key, never coins", async () => {
    expect(await routeForJob(db, { ...music, isAdmin: true }, { allowCoins: true })).toMatchObject({
      billing: "admin",
    });
  });
});
