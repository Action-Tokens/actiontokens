import type { Prisma } from "@actiontokens/db";
import { AppError, ErrorCodes } from "@actiontokens/errors";
import { z } from "zod";

import type { Context } from "../../context";
import { geocode } from "../agent/google";
import { enqueueJob } from "../jobs/queue";
import { isTimeZone } from "../event-finder/zoned";

/**
 * Admin › Event finder: daily event searches an admin sets up for an organization and an area. The
 * worker (services/event-finder/run.ts) runs each one at its local hour and drops live event pins
 * for the organization; this only manages the watches and reads what they did.
 */
type ServiceCtx = Pick<Context, "db" | "activity">;

export const UNLIMITED_CLAIMS = 0;

export const watchInput = z.object({
  id: z.string().optional(),
  organizationId: z.string().min(1, "Choose an organization"),
  /** A place name ("Davenport, IA"): what the search is told, and the centre unless one is picked. */
  areaName: z.string().trim().min(2, "Name the area to search").max(120),
  /** The centre picked on the map; without it the area's name is looked up. */
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  radiusKm: z.number().min(1, "At least 1 km").max(150, "At most 150 km"),
  interests: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  maxPinsPerRun: z.number().int().min(1).max(50).default(10),
  runHour: z.number().int().min(0).max(23).default(6),
  timeZone: z.string().refine(isTimeZone, "Unknown time zone"),
  /** Claims each pin allows; 0 is unlimited. */
  claimLimit: z.number().int().min(0).max(1_000_000).default(UNLIMITED_CLAIMS),
  autoCollect: z.boolean().default(false),
  layerId: z.string().min(1).nullish(),
  active: z.boolean().default(true),
});
export type WatchInput = z.infer<typeof watchInput>;

const notFound = () =>
  new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Event search not found" });

async function ownWatch(ctx: ServiceCtx, id: string) {
  const watch = await ctx.db.eventWatch.findUnique({
    where: { id },
    select: { id: true, organizationId: true, areaName: true },
  });
  if (!watch) throw notFound();
  ctx.activity.set({ targetType: "EventWatch", targetId: watch.id });
  return watch;
}

export async function listWatches(ctx: Pick<Context, "db">) {
  const watches = await ctx.db.eventWatch.findMany({
    orderBy: [{ active: "desc" }, { createdAt: "desc" }],
    include: {
      organization: { select: { id: true, name: true, avatarUrl: true } },
      layer: { select: { id: true, name: true } },
      _count: { select: { found: true } },
    },
  });
  return watches.map(({ _count, ...watch }) => ({ ...watch, pinnedTotal: _count.found }));
}

/** An approved organization's own layers, for the layer picker. */
export async function layersOfOrganization(ctx: Pick<Context, "db">, organizationId: string) {
  return ctx.db.pinLayer.findMany({
    where: { organizationId },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

/** Create or change a watch. A new one (or one changed) runs on the worker's next look. */
export async function saveWatch(ctx: ServiceCtx, adminId: string, input: WatchInput) {
  const organization = await ctx.db.organization.findUnique({
    where: { id: input.organizationId },
    select: { id: true, status: true },
  });
  if (organization?.status !== "APPROVED")
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Organization not found" });
  if (input.layerId) {
    const layer = await ctx.db.pinLayer.findFirst({
      where: { id: input.layerId, organizationId: organization.id },
      select: { id: true },
    });
    if (!layer) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Layer not found" });
  }
  const spot =
    input.latitude !== undefined && input.longitude !== undefined
      ? { lat: input.latitude, lng: input.longitude }
      : await geocode(input.areaName);
  if (!spot)
    throw new AppError(ErrorCodes.VALIDATION_FAILED, {
      message: "Couldn't find that area. Try the town and state, like “Davenport, IA”.",
    });

  const { id, ...fields } = input;
  const data = {
    ...fields,
    layerId: fields.layerId ?? null,
    interests: [...new Set(fields.interests.map((interest) => interest.toLowerCase()))],
    latitude: spot.lat,
    longitude: spot.lng,
    // A new or changed search runs on the worker's next look.
    nextRunAt: new Date(),
  } satisfies Prisma.EventWatchUncheckedUpdateInput;
  if (id) {
    await ownWatch(ctx, id);
    const watch = await ctx.db.eventWatch.update({ where: { id }, data, select: { id: true } });
    return { id: watch.id };
  }
  const watch = await ctx.db.eventWatch.create({
    data: { ...data, createdById: adminId },
    select: { id: true },
  });
  ctx.activity.set({ targetType: "EventWatch", targetId: watch.id });
  return { id: watch.id };
}

/** Pause or resume. Resuming runs it on the worker's next look. */
export async function setWatchActive(ctx: ServiceCtx, input: { id: string; active: boolean }) {
  await ownWatch(ctx, input.id);
  await ctx.db.eventWatch.update({
    where: { id: input.id },
    data: { active: input.active, ...(input.active ? { nextRunAt: new Date() } : {}) },
  });
  return { ok: true };
}

/** Delete a watch. Pins it already dropped stay (they end with their events). */
export async function removeWatch(ctx: ServiceCtx, id: string) {
  await ownWatch(ctx, id);
  await ctx.db.eventWatch.delete({ where: { id } });
  return { ok: true };
}

/** Run a watch now (also while paused). Doesn't move its daily run. */
export async function runWatchNow(ctx: ServiceCtx, id: string) {
  const watch = await ownWatch(ctx, id);
  // A second click while it runs reuses the same run; a retry would search twice.
  const job = await enqueueJob(
    ctx.db,
    "event.finder",
    { watchId: watch.id },
    { dedupe: true, maxAttempts: 1 },
  );
  return { jobId: job.id };
}

/** How a "Run now" is going: QUEUED, RUNNING, SUCCEEDED (with the run's summary) or FAILED. */
export async function runStatus(ctx: Pick<Context, "db">, jobId: string) {
  const job = await ctx.db.job.findUnique({
    where: { id: jobId },
    select: { type: true, status: true, result: true, lastError: true },
  });
  if (job?.type !== "event.finder")
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Run not found" });
  return { status: job.status, result: job.result ?? null, error: job.lastError ?? null };
}

/** The events a watch pinned, newest first, and whether each pin is still there. */
export async function foundEvents(ctx: ServiceCtx, input: { id: string; limit: number }) {
  await ownWatch(ctx, input.id);
  const rows = await ctx.db.foundEvent.findMany({
    where: { watchId: input.id },
    orderBy: { createdAt: "desc" },
    take: input.limit,
  });
  const pins = await ctx.db.pin.findMany({
    where: { id: { in: rows.flatMap((row) => (row.pinId ? [row.pinId] : [])) } },
    select: { id: true, endsAt: true },
  });
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const now = new Date();
  return rows.map((row) => {
    const pin = row.pinId ? byId.get(row.pinId) : undefined;
    return {
      ...row,
      pinStatus: !pin
        ? ("deleted" as const)
        : pin.endsAt < now
          ? ("ended" as const)
          : ("live" as const),
    };
  });
}
