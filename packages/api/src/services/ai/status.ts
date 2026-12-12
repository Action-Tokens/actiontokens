import {
  freeDailyLimit,
  freeUsesLeft,
  keyUsable,
  listKeys,
  platformProviders,
  providerServes,
  SLOTS,
  type Provider,
  type QuotaKind,
  type Slot,
  type SqlDb,
} from "@actiontokens/ai";

import type { Context } from "../../context";

/**
 * What the usage pill and the AI buttons show: unlimited (admin), else the free uses left today
 * and which kinds of work run on the person's own key.
 */
export async function aiStatus(ctx: Pick<Context, "db">, userId: string, isAdmin: boolean) {
  const limit = freeDailyLimit();
  const ownKeyNone = Object.fromEntries(SLOTS.map((s) => [s, null])) as Record<
    Slot,
    Provider | null
  >;
  if (isAdmin)
    return {
      unlimited: true as const,
      left: null,
      limit,
      ownKey: ownKeyNone,
      failingKeys: [] as { provider: Provider; status: string }[],
      platformProviders: platformProviders(),
    };
  const db = ctx.db;
  const [left, keys] = await Promise.all([freeUsesLeft(db, userId), listKeys(db, userId)]);
  const ownKey = Object.fromEntries(
    SLOTS.map((slot) => [
      slot,
      keys.find((k) => providerServes(k.provider, slot) && keyUsable(k))?.provider ?? null,
    ]),
  ) as Record<Slot, Provider | null>;
  return {
    unlimited: false as const,
    left: left as Record<QuotaKind, number>,
    limit,
    ownKey,
    failingKeys: keys
      .filter((k) => k.status !== "ok")
      .map((k) => ({ provider: k.provider, status: k.status })),
    platformProviders: platformProviders(),
  };
}
