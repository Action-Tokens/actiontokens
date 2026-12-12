import type { KeySource, Provider } from "./catalog";
import { newId, type SqlDb } from "./db";
import { priceCall, type AiTokens } from "./prices";

/** Who and what a call is for; every model call in it becomes one `ai_calls` row. */
export type UsageScope = {
  /** The person billed: whoever asked (an admin's own calls are logged to the admin). */
  userId: string;
  operation: string;
  jobId?: string | null;
  generationId?: string | null;
};

export type UsageRow = UsageScope & {
  provider: Provider;
  keySource: KeySource;
  /** Ran on the free daily allowance (counts toward the platform's daily free budget). */
  isFree?: boolean;
  model: string;
  tokens: AiTokens;
  /** Cost in millionths of a dollar, when the caller knows it (music, video); else from tokens. */
  costMicroUsd?: number;
  durationMs?: number;
  status?: "ok" | "failed";
  error?: string | null;
};

/** Write one row. Never throws: a logging problem must not break the AI call. */
export async function recordAiUsage(db: SqlDb, r: UsageRow): Promise<void> {
  const t = r.tokens;
  try {
    await db.$executeRawUnsafe(
      `INSERT INTO ai_calls (
         id, "userId", operation, provider, "keySource", "isFree", model,
         "inputTokens", "cachedInputTokens", "outputTokens", "reasoningTokens", images, units,
         "costMicroUsd", "durationMs", status, error, "jobId", "generationId"
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
      newId(),
      r.userId,
      r.operation,
      r.provider,
      r.keySource,
      r.isFree ?? false,
      r.model,
      Math.round(t.input ?? 0),
      Math.round(t.cachedInput ?? 0),
      Math.round(t.output ?? 0),
      Math.round(t.reasoning ?? 0),
      Math.round(t.images ?? 0),
      Math.round(t.units ?? 0),
      r.costMicroUsd ?? priceCall(r.model, t),
      Math.round(r.durationMs ?? 0),
      r.status ?? "ok",
      r.error?.slice(0, 500) ?? null,
      r.jobId ?? null,
      r.generationId ?? null,
    );
  } catch (e) {
    console.error("[ai-usage] could not record", e);
  }
}

/** Writes a call's tokens; given to the code making the call. */
export type UsageLogger = (
  tokens: AiTokens,
  extra?: {
    durationMs?: number;
    status?: "ok" | "failed";
    error?: string;
    model?: string;
    /** The run's cost in millionths of a dollar, for per-run pricing (music, video). */
    costMicroUsd?: number;
  },
) => Promise<void>;
