import { isPremiumQuota, type QuotaKind, type Slot } from "./catalog";
import type { SqlDb } from "./db";

/**
 * The free daily allowance on the platform's keys, per person, per UTC day, stored in `ai_usage`
 * (one row per person and day). Used when someone has no working key of their own. Admins
 * aren't limited.
 *
 *   text 50, image 10, music clips 5, songs 2, videos 1 (a day; AI_FREE_DAILY_*)
 *
 * Music and video cost real money per run, so they also need a verified email and stop for
 * everyone once the day's free spend reaches AI_FREE_DAILY_BUDGET_USD (default 50).
 */
export type { QuotaKind };

export const quotaKindOf = (slot: Slot): QuotaKind =>
  slot === "image" ? "image" : slot === "music" ? "musicClip" : slot === "video" ? "video" : "text";

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : d;
};

export const freeDailyLimit = (): Record<QuotaKind, number> => ({
  text: num(process.env.AI_FREE_DAILY_TEXT, 50),
  image: num(process.env.AI_FREE_DAILY_IMAGE, 10),
  musicClip: num(process.env.AI_FREE_DAILY_MUSIC_CLIP, 5),
  musicSong: num(process.env.AI_FREE_DAILY_MUSIC_SONG, 2),
  video: num(process.env.AI_FREE_DAILY_VIDEO, 1),
});

/** The most the platform spends on free music and video in one UTC day, in millionths of a dollar. */
export const dailyBudgetMicroUsd = () => {
  const usd = Number(process.env.AI_FREE_DAILY_BUDGET_USD);
  return Math.round((Number.isFinite(usd) && usd >= 0 ? usd : 50) * 1_000_000);
};

/** The column of `ai_usage` that counts each kind (a fixed list: never built from input). */
const COLUMN: Record<QuotaKind, string> = {
  text: "text",
  image: "image",
  musicClip: '"musicClip"',
  musicSong: '"musicSong"',
  video: "video",
};

const day = () => new Date().toISOString().slice(0, 10);
const startOfDay = () => new Date(`${day()}T00:00:00.000Z`);

/**
 * Take one of today's free uses in a single statement, so two requests at once can't both pass
 * the limit or lose each other's count. False when the limit is reached.
 */
export async function reserveFreeUse(db: SqlDb, userId: string, kind: QuotaKind) {
  const limit = freeDailyLimit()[kind];
  if (limit <= 0) return false;
  const col = COLUMN[kind];
  const rows = await db.$executeRawUnsafe(
    `INSERT INTO ai_usage ("userId", day, ${col}) VALUES ($1, $2::date, 1)
     ON CONFLICT ("userId", day) DO UPDATE SET ${col} = ai_usage.${col} + 1
     WHERE ai_usage.${col} < $3`,
    userId,
    day(),
    limit,
  );
  return rows > 0;
}

/** Give back a free use whose call failed (only if it is still the same day). */
export async function refundFreeUse(db: SqlDb, userId: string, kind: QuotaKind) {
  const col = COLUMN[kind];
  await db
    .$executeRawUnsafe(
      `UPDATE ai_usage SET ${col} = GREATEST(${col} - 1, 0) WHERE "userId" = $1 AND day = $2::date`,
      userId,
      day(),
    )
    .catch((e: unknown) => console.error("[ai] refund", e));
}

/** Free uses left today for this person, per kind. */
export async function freeUsesLeft(db: SqlDb, userId: string): Promise<Record<QuotaKind, number>> {
  const limit = freeDailyLimit();
  const rows = await db.$queryRawUnsafe<Partial<Record<QuotaKind, number>>[]>(
    `SELECT text, image, "musicClip", "musicSong", video FROM ai_usage
     WHERE "userId" = $1 AND day = $2::date`,
    userId,
    day(),
  );
  const used = rows[0] ?? {};
  const left = (k: QuotaKind) => Math.max(0, limit[k] - Number(used[k] ?? 0));
  return {
    text: left("text"),
    image: left("image"),
    musicClip: left("musicClip"),
    musicSong: left("musicSong"),
    video: left("video"),
  };
}

/** Free music and video spend so far today (UTC), in millionths of a dollar. */
export async function freeSpentToday(db: SqlDb): Promise<number> {
  const rows = await db.$queryRawUnsafe<{ spent: bigint | number | null }[]>(
    `SELECT COALESCE(SUM("costMicroUsd"), 0) AS spent FROM ai_calls
     WHERE "isFree" AND "createdAt" >= $1`,
    startOfDay(),
  );
  return Number(rows[0]?.spent ?? 0);
}

/** Whether the day's free budget is used up (music and video only; text and image are cheap). */
export async function freeBudgetUsedUp(db: SqlDb, kind: QuotaKind) {
  if (!isPremiumQuota(kind)) return false;
  return (await freeSpentToday(db)) >= dailyBudgetMicroUsd();
}
