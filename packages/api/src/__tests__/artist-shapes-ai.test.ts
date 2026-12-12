import { describe, expect, it, vi } from "vitest";

import type { Db } from "@actiontokens/db";
import { AppError, ErrorCodes } from "@actiontokens/errors";

import { createContext, type SessionUser } from "../context";
import { portalRouter } from "../root-portal";
import type { ChainGateway } from "../services/chain-gateway";
import { createCallerFactory } from "../trpc";

const png = Buffer.from("png");
const runWithModel = vi.hoisted(() => vi.fn());
vi.mock("../services/ai/quota", async (orig) => ({
  ...(await orig<typeof import("../services/ai/quota")>()),
  runWithModel,
}));
const fakeModel = {
  fill: vi.fn(),
  write: vi.fn(),
  image: vi.fn().mockResolvedValue(Buffer.from("png")),
  edit: vi.fn().mockResolvedValue(Buffer.from("png")),
};
vi.mock("@actiontokens/storage", () => ({
  renderOutlinePng: vi.fn().mockResolvedValue(Buffer.from("outline")),
  fetchPublicFile: vi.fn((url: string) =>
    url.includes("10.0.0.1")
      ? Promise.reject(
          new AppError(ErrorCodes.VALIDATION_FAILED, { message: "That address isn't public." }),
        )
      : Promise.resolve({ bytes: Buffer.from("png"), contentType: "image/png" }),
  ),
}));

const user: SessionUser = {
  id: "u1",
  role: "ARTIST",
  walletAddress: "GX",
  walletType: "freighter",
};

function setup() {
  runWithModel.mockReset();
  runWithModel.mockImplementation((_ctx, _ask, work: (m: typeof fakeModel) => unknown) =>
    work(fakeModel),
  );
  const db = {
    organization: { findUnique: vi.fn().mockResolvedValue({ id: "a1", status: "APPROVED" }) },
    user: { findUnique: vi.fn().mockResolvedValue({ suspendedAt: null }) },
    activityLog: { create: vi.fn() },
  };
  const caller = createCallerFactory(portalRouter)(
    createContext({
      db: db as unknown as Db,
      chain: {} as ChainGateway,
      app: "org",
      session: { user },
    }),
  );
  return { caller, db };
}

describe("Pin Studio's AI", () => {
  it("makes a silhouette as one AI image use", async () => {
    const { caller, db } = setup();
    const { image } = await caller.shapes.ai({ description: "a friendly troll" });
    expect(image).toBe(`data:image/png;base64,${png.toString("base64")}`);
    expect(runWithModel).toHaveBeenCalledTimes(1);
    expect(runWithModel.mock.calls[0]![1]).toMatchObject({
      userId: "u1",
      operation: "silhouette.draw",
      slot: "image",
    });
  });

  it("wants the rights tick before it uses a reference", async () => {
    const { caller } = setup();
    await expect(
      caller.shapes.ai({ description: "a troll", referenceUrl: "https://example.com/a.png" }),
    ).rejects.toThrow(/Confirm you can use the reference/);
    expect(runWithModel).not.toHaveBeenCalled();
    await expect(
      caller.shapes.ai({
        description: "a troll",
        referenceUrl: "https://example.com/a.png",
        rights: true,
      }),
    ).resolves.toBeDefined();
  });

  it("refuses a private link without using up a generation", async () => {
    const { caller } = setup();
    await expect(
      caller.shapes.ai({
        description: "a troll",
        referenceUrl: "http://10.0.0.1/a.png",
        rights: true,
      }),
    ).rejects.toThrow(/isn't public/);
    expect(runWithModel).not.toHaveBeenCalled();
  });

  it("stops, and says where to add a key, when today's free images are used up", async () => {
    const { caller } = setup();
    runWithModel.mockRejectedValue(
      new AppError(ErrorCodes.AI_LIMIT_REACHED, {
        message: "You've used today's 10 free AI images. Add your own key.",
      }),
    );
    await expect(caller.shapes.ai({ description: "a troll" })).rejects.toThrow(
      /today's 10 free AI images/,
    );
  });

  it("enhances an outline, and refuses one that isn't a plain path", async () => {
    const { caller } = setup();
    await caller.shapes.enhance({ path: "M10 10 L90 10 L50 90 Z", instruction: "smoother" });
    expect(runWithModel.mock.calls[0]![1]).toMatchObject({ operation: "silhouette.enhance" });
    await expect(caller.shapes.enhance({ path: 'M0 0"/><script>' })).rejects.toThrow();
  });
});
