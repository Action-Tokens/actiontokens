import { beforeEach, describe, expect, it, vi } from "vitest";

const ai = vi.hoisted(() => ({
  platformKey: vi.fn(),
  runAi: vi.fn(),
  webSearchText: vi.fn(),
  defaultModel: vi.fn((provider: string) => `${provider}-model`),
}));
vi.mock("@actiontokens/ai", () => ai);

import { platformEventSearch } from "../services/event-finder/search";

describe("the platform's event search", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    ai.defaultModel.mockImplementation((provider: string) => `${provider}-model`);
    ai.runAi.mockImplementation(
      async (_db: unknown, _req: unknown, work: (ai: unknown) => unknown) => work({ fake: true }),
    );
    ai.webSearchText.mockResolvedValue("[]");
  });

  it("uses Gemini when the platform has a key, uncounted and logged to the organization", async () => {
    ai.platformKey.mockImplementation((p: string) => (p === "gemini" ? "k" : undefined));
    await platformEventSearch({} as never, { userId: "u1", jobId: "j1" })("find");
    expect(ai.runAi.mock.calls[0]![1]).toMatchObject({
      userId: "u1",
      isAdmin: false,
      platformOnly: true,
      operation: "agent.events",
      jobId: "j1",
      provider: "gemini",
      model: "gemini-model",
    });
  });

  it("uses OpenAI's web search when there is no Gemini key", async () => {
    ai.platformKey.mockReturnValue(undefined);
    await platformEventSearch({} as never, { userId: "u1" })("find");
    expect(ai.runAi.mock.calls[0]![1]).toMatchObject({ provider: "openai", model: "openai-model" });
    expect(ai.webSearchText).toHaveBeenCalledWith({ fake: true }, "find");
  });
});
