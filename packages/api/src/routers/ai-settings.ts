// The AI & credits page (keys, models, usage) and the AI usage pill.
//
// Any signed-in person can save their own OpenAI / Gemini keys (encrypted; only the last 4
// characters come back) and pick a provider and model per kind of work. Admins use the platform's
// keys and only pick models. Usage: a person sees their own; admins can look at anyone's.
import { z } from "zod";

import {
  canStoreKeys,
  clearChoice,
  CURATED,
  listChoices,
  listKeys,
  liveModels,
  markKey,
  modelFitsSlot,
  platformProviders,
  PROVIDERS,
  providerServes,
  readKey,
  removeKey,
  saveKey,
  setChoice,
  SLOTS,
  toCredits,
  type KeyStatus,
  type SqlDb,
} from "@actiontokens/ai";
import { Prisma } from "@actiontokens/db";
import { AppError, ErrorCodes, isAppError } from "@actiontokens/errors";

import type { Context } from "../context";
import { aiStatus } from "../services/ai/status";
import { adminProcedure, authedProcedure, createRouter } from "../trpc";

const providerInput = z.enum(PROVIDERS);
const slotInput = z.enum(SLOTS);

type Ctx = Pick<Context, "db"> & { session: { user: { id: string; role: string } } };
const sql = (ctx: Ctx) => ctx.db;
const isAdmin = (ctx: Ctx) => ctx.session.user.role === "ADMIN";

/** Whose usage a screen shows: your own, or (admins only) one person's, or everyone's. */
type Target = {
  where: Prisma.AiCallWhereInput;
  sql: Prisma.Sql;
  /** Whose free uses and keys apply (null for "everyone"). */
  userId: string | null;
  scope: "self" | "person" | "all";
};

function usageTarget(ctx: Ctx, userId?: string): Target {
  const me = ctx.session.user.id;
  if (!userId || userId === me)
    return { where: { userId: me }, sql: Prisma.sql`"userId" = ${me}`, userId: me, scope: "self" };
  if (!isAdmin(ctx))
    throw new AppError(ErrorCodes.AUTH_ADMIN_ONLY, {
      message: "Only admins can view other people",
    });
  if (userId === "all") return { where: {}, sql: Prisma.sql`TRUE`, userId: null, scope: "all" };
  return {
    where: { userId },
    sql: Prisma.sql`"userId" = ${userId}`,
    userId,
    scope: "person",
  };
}

const rangeWhere = (from?: Date, to?: Date): Prisma.AiCallWhereInput =>
  (from ?? to) ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {};

/** History filters (all optional). */
const historyFilters = z.object({
  userId: z.string().optional(),
  from: z.date().optional(),
  to: z.date().optional(),
  operation: z.string().max(60).optional(),
  provider: providerInput.optional(),
  keySource: z.enum(["user", "platform"]).optional(),
  status: z.enum(["ok", "failed"]).optional(),
});

function historyWhere(target: Target, f: z.infer<typeof historyFilters>): Prisma.AiCallWhereInput {
  return {
    ...target.where,
    ...rangeWhere(f.from, f.to),
    ...(f.operation ? { operation: f.operation } : {}),
    ...(f.provider ? { provider: f.provider } : {}),
    ...(f.keySource ? { keySource: f.keySource } : {}),
    ...(f.status === "ok"
      ? { status: "ok" }
      : f.status === "failed"
        ? { status: { not: "ok" } }
        : {}),
  };
}

/** Names for the people on a page of rows. */
async function namesFor(ctx: Ctx, ids: string[]) {
  const users = await ctx.db.user.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, displayName: true, username: true, email: true },
  });
  // Users have no "name": the display name, else the username, else the email.
  const byId = new Map(users.map((u) => [u.id, u.displayName ?? u.username ?? u.email ?? null]));
  return (id: string) => byId.get(id) ?? `${id.slice(0, 4)}…${id.slice(-4)}`;
}

const startOfUtcDay = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

const sums = { costMicroUsd: true, inputTokens: true, outputTokens: true, images: true } as const;

export const aiSettingsRouter = createRouter({
  /** Everything the AI connections screen shows. */
  overview: authedProcedure.query(async ({ ctx }) => {
    const me = ctx.session.user.id;
    const [keys, choices, status] = await Promise.all([
      listKeys(sql(ctx), me),
      listChoices(sql(ctx), me),
      aiStatus(ctx, me, isAdmin(ctx)),
    ]);
    return {
      isAdmin: isAdmin(ctx),
      canStoreKeys: canStoreKeys(),
      platformProviders: platformProviders(),
      keys,
      choices,
      status,
    };
  }),

  /** Check a key with the provider (a free call), then store it encrypted. */
  saveKey: authedProcedure
    .input(
      z.object({
        provider: providerInput,
        apiKey: z.string().trim().min(10, "That doesn't look like an API key").max(400),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (!canStoreKeys())
        throw new AppError(ErrorCodes.CONFIG_MISSING, {
          message: "Saving AI keys isn't set up on this server yet. Ask an admin.",
        });
      const models = await liveModels(input.provider, input.apiKey);
      await saveKey(sql(ctx), ctx.session.user.id, input.provider, input.apiKey, models);
      return { provider: input.provider, last4: input.apiKey.slice(-4), models: models.length };
    }),

  /** Ask the provider about a saved key again (also clears an old failure once it works). */
  testKey: authedProcedure
    .input(z.object({ provider: providerInput }))
    .mutation(async ({ ctx, input }) => {
      const me = ctx.session.user.id;
      const apiKey = await readKey(sql(ctx), me, input.provider);
      if (!apiKey)
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "No key saved for that provider",
        });
      try {
        const models = await liveModels(input.provider, apiKey);
        await markKey(sql(ctx), me, input.provider, "ok", null, models);
        return { status: "ok" as KeyStatus, message: null };
      } catch (e) {
        if (!isAppError(e) || e.code !== ErrorCodes.AI_KEY_REJECTED) throw e;
        const status = (e.details?.status as KeyStatus | undefined) ?? "error";
        await markKey(sql(ctx), me, input.provider, status, e.message);
        return { status, message: e.message };
      }
    }),

  removeKey: authedProcedure
    .input(z.object({ provider: providerInput }))
    .mutation(async ({ ctx, input }) => {
      await removeKey(sql(ctx), ctx.session.user.id, input.provider);
      return { provider: input.provider };
    }),

  /** Pick the provider and model for one kind of work. */
  setChoice: authedProcedure
    .input(
      z.object({ slot: slotInput, provider: providerInput, model: z.string().min(1).max(120) }),
    )
    .mutation(async ({ ctx, input }) => {
      const me = ctx.session.user.id;
      if (!providerServes(input.provider, input.slot))
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "That provider can't do this kind of work yet",
        });
      if (isAdmin(ctx) && !platformProviders().includes(input.provider))
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "The platform has no key for that provider",
        });
      // People: a model from the curated list, or one their own key lists for this slot.
      const live = isAdmin(ctx)
        ? []
        : ((await listKeys(sql(ctx), me)).find((k) => k.provider === input.provider)?.models ?? []);
      const allowed =
        CURATED[input.provider][input.slot].includes(input.model) ||
        (live.includes(input.model) && modelFitsSlot(input.provider, input.model, input.slot));
      if (!allowed)
        throw new AppError(ErrorCodes.VALIDATION_FAILED, {
          message: "That model isn't offered here",
        });
      await setChoice(sql(ctx), me, input);
      return input;
    }),

  clearChoice: authedProcedure
    .input(z.object({ slot: slotInput }))
    .mutation(async ({ ctx, input }) => {
      await clearChoice(sql(ctx), ctx.session.user.id, input.slot);
      return input;
    }),

  /**
   * What one AI answer cost, shown under it: the signed-in person's calls since the moment they
   * asked, for the given operations, job or Studio run. A job's calls are matched by its id
   * whenever they happened. Rows are written before the answer returns, so this is complete
   * once the answer is on screen (a job's, once the job is done).
   */
  callCost: authedProcedure
    .input(
      z.object({
        since: z.date(),
        operations: z.array(z.string().max(60)).max(10).optional(),
        jobId: z.string().max(100).optional(),
        /** Several jobs that together made one answer (the map editor's plan, edit and look). */
        jobIds: z.array(z.string().max(100)).max(20).optional(),
        generationId: z.string().max(100).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      // A job an admin started may be logged to someone else (the event finder logs to the
      // artist), so admins look a job up by its id alone; everyone else sees only their own.
      const byJob = Boolean(input.jobIds?.length || input.jobId);
      const where: Prisma.AiCallWhereInput =
        byJob && isAdmin(ctx) ? {} : { userId: ctx.session.user.id };
      if (input.jobIds?.length) where.jobId = { in: input.jobIds };
      else if (input.jobId) where.jobId = input.jobId;
      else if (input.generationId) where.generationId = input.generationId;
      else {
        // A little slack for clock differences between the browser and the server.
        where.createdAt = { gte: new Date(input.since.getTime() - 5_000) };
        if (input.operations?.length) where.operation = { in: input.operations };
      }
      const rows = await ctx.db.aiCall.findMany({
        where,
        orderBy: { createdAt: "asc" },
        take: 200,
        select: {
          provider: true,
          model: true,
          keySource: true,
          isFree: true,
          status: true,
          costMicroUsd: true,
          inputTokens: true,
          outputTokens: true,
          images: true,
        },
      });
      const costMicroUsd = rows.reduce((s, r) => s + r.costMicroUsd, 0);
      const sources = [...new Set(rows.map((r) => r.keySource))];
      return {
        calls: rows.length,
        failedCalls: rows.filter((r) => r.status !== "ok").length,
        costMicroUsd,
        usd: costMicroUsd / 1_000_000,
        credits: toCredits(costMicroUsd),
        inputTokens: rows.reduce((s, r) => s + r.inputTokens, 0),
        outputTokens: rows.reduce((s, r) => s + r.outputTokens, 0),
        images: rows.reduce((s, r) => s + r.images, 0),
        models: [...new Set(rows.map((r) => r.model))],
        providers: [...new Set(rows.map((r) => r.provider))],
        /** "user": their own key (the provider bills them); "platform": ours; "mixed": both. */
        keySource: sources.length > 1 ? "mixed" : (sources[0] ?? "platform"),
        free: rows.length > 0 && rows.every((r) => r.isFree),
        /** A call used a model with no price listed, so the cost shown is too low. */
        unpriced: rows.some((r) => r.costMicroUsd === 0 && r.status === "ok"),
      };
    }),

  /** Totals for the pill and its popover: today and the last `days` days. */
  usage: authedProcedure
    .input(
      z.object({
        userId: z.string().optional(),
        days: z.number().int().min(1).max(90).default(30),
      }),
    )
    .query(async ({ ctx, input }) => {
      const target = usageTarget(ctx, input.userId);
      const since = new Date(Date.now() - input.days * 86_400_000);
      const today = startOfUtcDay();
      const sum = { costMicroUsd: true, inputTokens: true, outputTokens: true } as const;
      const [day, range, byOperation, status] = await Promise.all([
        ctx.db.aiCall.aggregate({
          where: { ...target.where, createdAt: { gte: today } },
          _sum: sum,
          _count: true,
        }),
        ctx.db.aiCall.aggregate({
          where: { ...target.where, createdAt: { gte: since } },
          _sum: sum,
          _count: true,
        }),
        ctx.db.aiCall.groupBy({
          by: ["operation", "keySource"],
          where: { ...target.where, createdAt: { gte: since } },
          _sum: sum,
          _count: true,
        }),
        aiStatus(ctx, target.userId ?? ctx.session.user.id, target.userId ? false : isAdmin(ctx)),
      ]);
      const totals = (a: typeof day) => ({
        calls: a._count,
        credits: toCredits(a._sum.costMicroUsd ?? 0),
        inputTokens: a._sum.inputTokens ?? 0,
        outputTokens: a._sum.outputTokens ?? 0,
      });
      return {
        today: totals(day),
        range: { days: input.days, ...totals(range) },
        byOperation: byOperation
          .map((g) => ({
            operation: g.operation,
            keySource: g.keySource,
            calls: g._count,
            credits: toCredits(g._sum.costMicroUsd ?? 0),
            inputTokens: g._sum.inputTokens ?? 0,
            outputTokens: g._sum.outputTokens ?? 0,
          }))
          .sort((a, b) => b.credits - a.credits || b.calls - a.calls),
        status,
      };
    }),

  /** The AI page: totals (and the period before), credits per day, and where they went. */
  report: authedProcedure
    .input(
      z.object({
        userId: z.string().optional(),
        from: z.date().optional(),
        to: z.date().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const target = usageTarget(ctx, input.userId);
      const where = { ...target.where, ...rangeWhere(input.from, input.to) };
      const span = input.from ? (input.to ?? new Date()).getTime() - input.from.getTime() : 0;
      const before = input.from
        ? {
            ...target.where,
            createdAt: { gte: new Date(input.from.getTime() - span), lt: input.from },
          }
        : null;
      const range = Prisma.sql`${input.from ? Prisma.sql`AND "createdAt" >= ${input.from}` : Prisma.empty}
        ${input.to ? Prisma.sql`AND "createdAt" < ${input.to}` : Prisma.empty}`;

      const [all, failed, ownKey, freeCalls, prev, daily, byOperation, byModel, byPerson] =
        await Promise.all([
          ctx.db.aiCall.aggregate({ where, _sum: sums, _count: true }),
          ctx.db.aiCall.count({ where: { ...where, status: { not: "ok" } } }),
          ctx.db.aiCall.count({ where: { ...where, keySource: "user" } }),
          ctx.db.aiCall.count({ where: { ...where, isFree: true } }),
          before ? ctx.db.aiCall.aggregate({ where: before, _sum: sums, _count: true }) : null,
          ctx.db.$queryRaw<{ day: string; micro: number; calls: number }[]>`
          SELECT to_char("createdAt", 'YYYY-MM-DD') AS day,
                 COALESCE(SUM("costMicroUsd"), 0)::float8 AS micro, COUNT(*)::int AS calls
          FROM ai_calls WHERE ${target.sql} ${range} GROUP BY 1 ORDER BY 1`,
          ctx.db.aiCall.groupBy({ by: ["operation"], where, _sum: sums, _count: true }),
          ctx.db.aiCall.groupBy({ by: ["provider", "model"], where, _sum: sums, _count: true }),
          target.scope === "all"
            ? ctx.db.aiCall.groupBy({
                by: ["userId"],
                where,
                _sum: { costMicroUsd: true },
                _count: true,
                _max: { createdAt: true },
              })
            : Promise.resolve([]),
        ]);
      const names = await namesFor(
        ctx,
        byPerson.map((b) => b.userId),
      );
      const totals = (a: typeof all) => ({
        calls: a._count,
        credits: toCredits(a._sum.costMicroUsd ?? 0),
        inputTokens: a._sum.inputTokens ?? 0,
        outputTokens: a._sum.outputTokens ?? 0,
        images: a._sum.images ?? 0,
      });
      const group = (g: {
        _count: number;
        _sum: {
          costMicroUsd: number | null;
          inputTokens: number | null;
          outputTokens: number | null;
          images: number | null;
        };
      }) => ({
        calls: g._count,
        credits: toCredits(g._sum.costMicroUsd ?? 0),
        tokens: (g._sum.inputTokens ?? 0) + (g._sum.outputTokens ?? 0),
        images: g._sum.images ?? 0,
      });
      return {
        scope: target.scope,
        totals: { ...totals(all), failed, ownKeyCalls: ownKey, freeCalls },
        previous: prev ? totals(prev) : null,
        daily: daily.map((d) => ({ day: d.day, credits: toCredits(d.micro), calls: d.calls })),
        byOperation: byOperation
          .map((g) => ({ operation: g.operation, ...group(g) }))
          .sort((a, b) => b.credits - a.credits || b.calls - a.calls),
        byModel: byModel
          .map((g) => ({ provider: g.provider, model: g.model, ...group(g) }))
          .sort((a, b) => b.credits - a.credits || b.calls - a.calls),
        byPerson: byPerson
          .map((b) => ({
            userId: b.userId,
            name: names(b.userId),
            calls: b._count,
            credits: toCredits(b._sum.costMicroUsd ?? 0),
            lastUsedAt: b._max.createdAt,
          }))
          .sort((a, b) => b.credits - a.credits || b.calls - a.calls)
          .slice(0, 10),
      };
    }),

  /** The calls themselves, newest first: when, who, what, provider and model, tokens, cost. */
  history: authedProcedure
    .input(
      historyFilters.extend({
        cursor: z.string().nullish(),
        limit: z.number().int().min(1).max(100).default(30),
      }),
    )
    .query(async ({ ctx, input }) => {
      const target = usageTarget(ctx, input.userId);
      const rows = await ctx.db.aiCall.findMany({
        where: historyWhere(target, input),
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: input.limit + 1,
        ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
      });
      const page = rows.slice(0, input.limit);
      const name = await namesFor(
        ctx,
        page.map((r) => r.userId),
      );
      return {
        items: page.map((r) => ({
          id: r.id,
          at: r.createdAt,
          operation: r.operation,
          provider: r.provider,
          model: r.model,
          keySource: r.keySource,
          isFree: r.isFree,
          inputTokens: r.inputTokens,
          cachedInputTokens: r.cachedInputTokens,
          outputTokens: r.outputTokens,
          reasoningTokens: r.reasoningTokens,
          images: r.images,
          units: r.units,
          credits: toCredits(r.costMicroUsd),
          durationMs: r.durationMs,
          status: r.status,
          error: r.error,
          jobId: r.jobId,
          by: name(r.userId),
        })),
        nextCursor: rows.length > input.limit ? (page.at(-1)?.id ?? null) : null,
      };
    }),

  /** The filtered calls as rows for a CSV file (newest first, at most 10,000). */
  exportHistory: authedProcedure.input(historyFilters).mutation(async ({ ctx, input }) => {
    const target = usageTarget(ctx, input.userId);
    const rows = await ctx.db.aiCall.findMany({
      where: historyWhere(target, input),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 10_000,
    });
    const name = await namesFor(
      ctx,
      rows.map((r) => r.userId),
    );
    return rows.map((r) => ({
      at: r.createdAt,
      operation: r.operation,
      by: name(r.userId),
      provider: r.provider,
      model: r.model,
      keySource: r.keySource,
      free: r.isFree,
      inputTokens: r.inputTokens,
      cachedInputTokens: r.cachedInputTokens,
      outputTokens: r.outputTokens,
      reasoningTokens: r.reasoningTokens,
      images: r.images,
      units: r.units,
      credits: toCredits(r.costMicroUsd),
      usd: r.costMicroUsd / 1_000_000,
      durationMs: r.durationMs,
      status: r.status,
      error: r.error ?? "",
    }));
  }),

  /** Admins: people who used AI in the last 30 days, most recent first. */
  people: adminProcedure
    .input(z.object({ search: z.string().trim().max(80).optional() }))
    .query(async ({ ctx, input }) => {
      const since = new Date(Date.now() - 30 * 86_400_000);
      const used = await ctx.db.aiCall.groupBy({
        by: ["userId"],
        where: { createdAt: { gte: since } },
        _sum: { costMicroUsd: true },
        _count: true,
        _max: { createdAt: true },
      });
      const users = await ctx.db.user.findMany({
        where: {
          id: { in: used.map((u) => u.userId) },
          ...(input.search
            ? {
                OR: [
                  { displayName: { contains: input.search, mode: "insensitive" as const } },
                  { username: { contains: input.search, mode: "insensitive" as const } },
                  { email: { contains: input.search, mode: "insensitive" as const } },
                ],
              }
            : {}),
        },
        select: { id: true, displayName: true, username: true, email: true },
        take: 200,
      });
      const usage = new Map(used.map((u) => [u.userId, u]));
      return users
        .map((u) => {
          const x = usage.get(u.id);
          return {
            id: u.id,
            name: u.displayName ?? u.username ?? u.email ?? u.id,
            calls30d: x?._count ?? 0,
            credits30d: toCredits(x?._sum.costMicroUsd ?? 0),
            lastUsedAt: x?._max.createdAt ?? null,
          };
        })
        .sort((a, b) => (b.lastUsedAt?.getTime() ?? 0) - (a.lastUsedAt?.getTime() ?? 0));
    }),
});
