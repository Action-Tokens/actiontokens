import { freeUsesLeft, runAi, type Slot } from "@actiontokens/ai";
import type { SqlDb } from "@actiontokens/ai";

import type { Context } from "../../context";
import { modelFor, type AiModel } from "./model";

/**
 * Every AI call in the portal goes through `AiRunner`: it picks the person's own key, else one of
 * their free daily uses on the platform's keys (see @actiontokens/ai), makes the model, and logs the
 * call. Tests pass a runner that hands the work a fake model.
 */
type QuotaCtx = Pick<Context, "db">;

/** Who is asking and what for. */
export type AiAsk = {
  userId: string;
  /** Admins use the platform's keys and aren't limited. */
  unlimited: boolean;
  operation: string;
  slot?: Extract<Slot, "text" | "image">;
};

export type AiRunner = <T>(
  ctx: QuotaCtx,
  ask: AiAsk,
  work: (model: AiModel) => Promise<T>,
) => Promise<T>;

/** The real runner. */
export const runWithModel: AiRunner = (ctx, ask, work) =>
  runAi(
    ctx.db,
    {
      userId: ask.userId,
      isAdmin: ask.unlimited,
      slot: ask.slot ?? "text",
      operation: ask.operation,
    },
    (ai) => work(modelFor(ai)),
  );

/** What the pill shows: the free uses left today and which kinds run on the person's own key. */
export async function aiRemaining(ctx: QuotaCtx, who: { userId: string; unlimited: boolean }) {
  if (who.unlimited) return { text: null, image: null, unlimited: true as const };
  const left = await freeUsesLeft(ctx.db, who.userId);
  return { text: left.text, image: left.image, unlimited: false as const };
}
