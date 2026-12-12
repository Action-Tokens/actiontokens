import { AppError, ErrorCodes, isAppError } from "@actiontokens/errors";

import {
  CURATED,
  isPremiumQuota,
  PROVIDER_INFO,
  PROVIDERS,
  providerServes,
  QUOTA_LABEL,
  type KeySource,
  type Provider,
  type QuotaKind,
  type Slot,
} from "./catalog";
import type { SqlDb } from "./db";
import {
  classifyKeyError,
  keyUsable,
  keyWorked,
  listChoices,
  listKeys,
  markKey,
  readKey,
  type ModelChoice,
} from "./keys";
import {
  dailyBudgetMicroUsd,
  freeBudgetUsedUp,
  freeDailyLimit,
  quotaKindOf,
  refundFreeUse,
  reserveFreeUse,
} from "./quota";
import { recordAiUsage, type UsageLogger, type UsageScope } from "./usage";

/* ── The platform's own keys and default models ────────────────────────────── */

export const platformKey = (p: Provider): string | undefined => {
  const v = (p === "openai" ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY)?.trim();
  return v || undefined;
};

/** Providers the platform has a key for. */
export const platformProviders = (): Provider[] => PROVIDERS.filter((p) => platformKey(p));

/** The platform's default model for a slot on a provider (overridable per environment). */
export function defaultModel(provider: Provider, slot: Slot): string {
  const env = process.env;
  if (provider === "openai") {
    const text = env.OPENAI_TEXT_MODEL ?? "gpt-5.4-mini";
    if (slot === "image") return env.OPENAI_IMAGE_MODEL ?? "gpt-image-2";
    if (slot === "agent") return env.OPENAI_AGENT_MODEL ?? text;
    if (slot === "map") return env.OPENAI_MAP_MODEL ?? text;
    return text;
  }
  if (slot === "image") return env.GEMINI_IMAGE_MODEL ?? CURATED.gemini.image[0]!;
  if (slot === "music") return CURATED.gemini.music[0]!;
  if (slot === "video") return CURATED.gemini.video[0]!;
  return env.GEMINI_TEXT_MODEL ?? CURATED.gemini.text[0]!;
}

/** Which platform provider the free allowance uses (AI_FREE_PROVIDER, else OpenAI), where it can serve the slot. */
function freeProvider(slot: Slot): Provider | undefined {
  const wanted = process.env.AI_FREE_PROVIDER === "gemini" ? "gemini" : "openai";
  const usable = platformProviders().filter((p) => providerServes(p, slot));
  return usable.includes(wanted) ? wanted : usable[0];
}

export type AiConfig = { provider: Provider; model: string; apiKey: string; source: KeySource };

/** Pins a call to one provider (and model): Studio's models belong to a provider. */
export type Force = { provider?: Provider; model?: string };

/** Admins: their own choice among the platform's providers, else the free-allowance default. */
function platformConfig(slot: Slot, choice?: ModelChoice, force: Force = {}): AiConfig {
  const chosen =
    !force.provider &&
    choice &&
    platformKey(choice.provider) &&
    providerServes(choice.provider, slot)
      ? choice
      : undefined;
  const provider = force.provider ?? chosen?.provider ?? freeProvider(slot);
  const apiKey = provider && platformKey(provider);
  if (!provider || !apiKey)
    throw new AppError(ErrorCodes.CONFIG_MISSING, {
      message: "AI isn't set up on this server (no platform OpenAI or Gemini key for this).",
    });
  const model = force.model ?? chosen?.model ?? defaultModel(provider, slot);
  return { provider, model, apiKey, source: "platform" };
}

/* ── Who is asking, and what for ───────────────────────────────────────────── */

export type AiRequest = {
  /** The signed-in person (billed, and whose own key is tried first). */
  userId: string;
  /** Admins use the platform's keys and aren't limited. */
  isAdmin: boolean;
  /**
   * Background work nobody asked for by name (shared tags for a pin): the platform's key, not
   * counted against anyone's allowance, still logged to `userId`.
   */
  platformOnly?: boolean;
  slot: Slot;
  operation: string;
  jobId?: string | null;
  generationId?: string | null;
  /** Use this provider (and model) whatever the person chose. */
  provider?: Provider;
  model?: string;
  /** Which free allowance this counts against, when the slot alone doesn't say (a song). */
  quota?: QuotaKind;
  /** The person's email is verified: music and video on the free allowance need it. */
  verified?: boolean;
};

const scopeOf = (r: AiRequest): UsageScope => ({
  userId: r.userId,
  operation: r.operation,
  jobId: r.jobId,
  generationId: r.generationId,
});

const kindOf = (r: AiRequest): QuotaKind => r.quota ?? quotaKindOf(r.slot);

/** A resolved config plus what the call code needs to log its usage. */
export type AiCall = AiConfig & {
  /** Writes one usage row for a call made with this config. */
  log: UsageLogger;
  /** This call runs on the free daily allowance. */
  free: boolean;
};

function callFor(db: SqlDb, req: AiRequest, cfg: AiConfig, free: boolean): AiCall {
  const scope = scopeOf(req);
  const log: UsageLogger = (tokens, extra) =>
    recordAiUsage(db, {
      ...scope,
      provider: cfg.provider,
      keySource: cfg.source,
      isFree: free,
      model: extra?.model ?? cfg.model,
      tokens,
      costMicroUsd: extra?.costMicroUsd,
      durationMs: extra?.durationMs,
      status: extra?.status,
      error: extra?.error,
    });
  return { ...cfg, log, free };
}

/**
 * The person's own key for this slot, if they have a usable one: the provider they chose for the
 * slot, else the first provider they have a key for that can do the slot.
 */
async function ownConfig(
  db: SqlDb,
  userId: string,
  slot: Slot,
  force: Force = {},
): Promise<AiConfig | null> {
  const [keys, choices] = await Promise.all([listKeys(db, userId), listChoices(db, userId)]);
  const choice = choices.find((c) => c.slot === slot);
  const candidates = keys.filter(
    (k) =>
      providerServes(k.provider, slot) &&
      keyUsable(k) &&
      (!force.provider || k.provider === force.provider),
  );
  const key =
    candidates.find((k) => k.provider === (force.provider ?? choice?.provider)) ??
    candidates.sort((a, b) => PROVIDERS.indexOf(a.provider) - PROVIDERS.indexOf(b.provider))[0];
  if (!key) return null;
  const apiKey = await readKey(db, userId, key.provider);
  if (!apiKey) return null;
  const chosenHere = choice?.provider === key.provider ? choice.model : undefined;
  const model = force.model ?? chosenHere ?? CURATED[key.provider][slot][0]!;
  return { provider: key.provider, model, apiKey, source: "user" };
}

/* ── Errors people see ─────────────────────────────────────────────────────── */

type KeyFailure = { provider: Provider; status: "invalid" | "no_credits" | "error" };
type FreeDenied = "limit" | "unverified" | "paused";

function limitError(kind: QuotaKind, why: FreeDenied, failed?: KeyFailure) {
  const n = freeDailyLimit()[kind];
  const what = QUOTA_LABEL[kind];
  let message: string;
  if (why === "unverified")
    message = `Verify your email to use the free ${what}. Or add your own OpenAI or Gemini key on the AI & credits page.`;
  else if (why === "paused")
    message = `Free ${what} are paused for today. Add your own key on the AI & credits page, or try again tomorrow.`;
  else if (failed)
    message = `Your ${PROVIDER_INFO[failed.provider].label} key ${failed.status === "no_credits" ? "is out of credits" : "was rejected"}, and today's ${n} free ${what} are used up. Top up your ${PROVIDER_INFO[failed.provider].label} account or add another key on the AI & credits page.`;
  else
    message = `You've used today's ${n} free ${what}. Add your own OpenAI or Gemini key on the AI & credits page to keep going.`;
  return new AppError(ErrorCodes.AI_LIMIT_REACHED, { message, details: { kind, why } });
}

/** A provider error, worded for people. App errors pass through unchanged. */
export function friendlyAiError(e: unknown): AppError {
  if (isAppError(e)) return e;
  const err = e as { status?: number; message?: string } | null;
  const text = err?.message ?? String(e);
  console.error("[ai]", e);
  let message = "The AI couldn't finish that. Try again.";
  if (/safety|moderation|policy|blocked/i.test(text))
    message = "That was blocked by the AI's safety filter. Try wording it differently.";
  else if (err?.status === 429 || /rate limit|429/i.test(text))
    message = "The AI is busy right now. Try again in a moment.";
  return new AppError(ErrorCodes.AI_GENERATION_FAILED, { message, cause: e });
}

/**
 * Take one free use for a request, or say why not. Admins never get here. Music and video need
 * a verified email and a day's free budget that isn't used up.
 */
async function takeFreeUse(db: SqlDb, req: AiRequest, kind: QuotaKind): Promise<FreeDenied | null> {
  if (isPremiumQuota(kind)) {
    if (!req.verified) return "unverified";
    if (await freeBudgetUsedUp(db, kind)) return "paused";
  }
  return (await reserveFreeUse(db, req.userId, kind)) ? null : "limit";
}

/* ── Running a call ────────────────────────────────────────────────────────── */

/**
 * Run `work` with the right key and model, in this order:
 * 1. the person's own key for the slot, while it works;
 * 2. if there is none, or the provider rejects it (invalid, out of credits), one of their free
 *    daily uses on the platform's keys (the key is marked as failing so it isn't retried on
 *    every click);
 * 3. with no free uses left, AI_LIMIT_REACHED, which tells the person to add a key.
 * Admins always use the platform's keys, unlimited. Every model call is logged.
 */
export async function runAi<T>(
  db: SqlDb,
  req: AiRequest,
  work: (ai: AiCall) => Promise<T>,
): Promise<T> {
  const force = { provider: req.provider, model: req.model };
  let failed: KeyFailure | undefined;
  if (!req.isAdmin && !req.platformOnly) {
    const own = await ownConfig(db, req.userId, req.slot, force);
    if (own) {
      try {
        const out = await work(callFor(db, req, own, false));
        await keyWorked(db, req.userId, own.provider);
        return out;
      } catch (e) {
        const why = classifyKeyError(e);
        if (!why) throw friendlyAiError(e);
        await markKey(db, req.userId, own.provider, why.status, why.message);
        failed = {
          provider: own.provider,
          status: why.status === "no_credits" ? "no_credits" : "invalid",
        };
      }
    }
  }
  return onPlatform(db, req, work, failed);
}

async function onPlatform<T>(
  db: SqlDb,
  req: AiRequest,
  work: (ai: AiCall) => Promise<T>,
  failed?: KeyFailure,
): Promise<T> {
  const choices = req.isAdmin ? await listChoices(db, req.userId) : [];
  const cfg = platformConfig(
    req.slot,
    choices.find((c) => c.slot === req.slot),
    { provider: req.provider, model: req.model },
  );
  const kind = kindOf(req);
  const counted = !req.isAdmin && !req.platformOnly;
  if (counted) {
    const denied = await takeFreeUse(db, req, kind);
    if (denied) throw limitError(kind, denied, failed);
  }
  try {
    return await work(callFor(db, req, cfg, counted));
  } catch (e) {
    if (counted) await refundFreeUse(db, req.userId, kind);
    throw friendlyAiError(e);
  }
}

/* ── Jobs (the worker makes the calls) ─────────────────────────────────────── */

/** What a job's payload carries about its AI: no secrets, the worker reads keys itself. */
export type JobAiRoute = {
  source: KeySource;
  provider: Provider;
  model: string;
  isAdmin: boolean;
  /** The person who asked (billed, and whose key is read). */
  userId: string;
  /**
   * Who pays: `user` their own key, `free` the free daily allowance (one use already taken),
   * `admin` the platform's key with nothing counted (admins, or work part of an earlier use), `coins` the platform's key paid for with Studio coins.
   */
  billing: "user" | "free" | "admin" | "coins";
};

/**
 * Decide a job's key before it's queued: the person's own key if they have a usable one, else one
 * free use is taken now, else AI_LIMIT_REACHED. With `uncounted` the job is part of something
 * already counted (running a reviewed plan): no free use is taken or given back. With `allowCoins` (Studio), a person who has no
 * free use left is not refused: the job runs on the platform's key and the caller charges coins.
 */
export async function routeForJob(
  db: SqlDb,
  req: AiRequest,
  opts: { allowCoins?: boolean; uncounted?: boolean } = {},
): Promise<JobAiRoute> {
  const force = { provider: req.provider, model: req.model };
  if (!req.isAdmin) {
    const own = await ownConfig(db, req.userId, req.slot, force);
    if (own)
      return {
        source: "user",
        provider: own.provider,
        model: own.model,
        isAdmin: false,
        userId: req.userId,
        billing: "user",
      };
  }
  const choices = req.isAdmin ? await listChoices(db, req.userId) : [];
  const cfg = platformConfig(
    req.slot,
    choices.find((c) => c.slot === req.slot),
    force,
  );
  const base = {
    source: "platform" as const,
    provider: cfg.provider,
    model: cfg.model,
    isAdmin: req.isAdmin,
    userId: req.userId,
  };
  if (req.isAdmin || opts.uncounted) return { ...base, billing: "admin" };
  const kind = kindOf(req);
  const denied = await takeFreeUse(db, req, kind);
  if (!denied) return { ...base, billing: "free" };
  if (opts.allowCoins) return { ...base, billing: "coins" };
  throw limitError(kind, denied);
}

/** Give back the free use a job took, when it couldn't be queued. */
export async function refundJobRoute(db: SqlDb, req: AiRequest, route: JobAiRoute) {
  if (route.billing === "free") await refundFreeUse(db, req.userId, kindOf(req));
}

/**
 * In the worker: run a job's model calls on the key it was routed to. If the person's key is
 * rejected partway, the rest of the job moves to one free use on the platform's keys (taken
 * once per job), or fails with AI_LIMIT_REACHED when none are left.
 */
export function jobAi(db: SqlDb, job: Omit<AiRequest, "userId" | "isAdmin">, route: JobAiRoute) {
  const req: AiRequest = { ...job, userId: route.userId, isAdmin: route.isAdmin };
  const kind = kindOf(req);
  const force: Force = { provider: route.provider, model: route.model };
  const onFree = route.billing === "free";

  let current: Promise<{ cfg: AiConfig; free: boolean }> = (async () => {
    if (route.source === "platform") {
      const key = platformKey(route.provider);
      const cfg: AiConfig = key
        ? { provider: route.provider, model: route.model, apiKey: key, source: "platform" }
        : platformConfig(req.slot, undefined, { model: route.model });
      return { cfg, free: onFree };
    }
    const apiKey = await readKey(db, req.userId, route.provider);
    if (apiKey)
      return {
        cfg: { provider: route.provider, model: route.model, apiKey, source: "user" as const },
        free: false,
      };
    return moveToPlatform();
  })();
  let moved: Promise<{ cfg: AiConfig; free: boolean }> | null = null;
  /** A free use is held by this job (taken when it was queued, or when its own key failed). */
  let holdsFree = onFree;

  function moveToPlatform(failed?: KeyFailure) {
    moved ??= (async () => {
      if (!req.isAdmin) {
        const denied = await takeFreeUse(db, req, kind);
        if (denied) throw limitError(kind, denied, failed);
      }
      const cfg = platformConfig(req.slot, undefined, force);
      holdsFree = !req.isAdmin;
      return { cfg, free: !req.isAdmin };
    })();
    return moved;
  }

  return {
    /** Give back the free use this job holds, when the job didn't work. */
    async refundFree() {
      if (!holdsFree) return;
      holdsFree = false;
      await refundFreeUse(db, req.userId, kind);
    },
    /** The config calls currently use (the first call waits for it). */
    config: async () => (await current).cfg,
    async run<T>(work: (ai: AiCall) => Promise<T>): Promise<T> {
      const { cfg, free } = await current;
      try {
        const out = await work(callFor(db, req, cfg, free));
        if (cfg.source === "user") await keyWorked(db, req.userId, cfg.provider);
        return out;
      } catch (e) {
        const why = cfg.source === "user" ? classifyKeyError(e) : null;
        if (!why) throw e;
        await markKey(db, req.userId, cfg.provider, why.status, why.message);
        current = moveToPlatform({
          provider: cfg.provider,
          status: why.status === "no_credits" ? "no_credits" : "invalid",
        });
        const next = await current;
        return work(callFor(db, req, next.cfg, next.free));
      }
    },
  };
}
export type JobAi = ReturnType<typeof jobAi>;

export { dailyBudgetMicroUsd };
