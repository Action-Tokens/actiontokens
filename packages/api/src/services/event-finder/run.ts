import { Prisma, type EventWatch } from "@actiontokens/db";

import type { Context } from "../../context";
import { metresBetween } from "../agent/area";
import { createEvent } from "../artist/events";
import { createPin, MAX_RADIUS_METERS } from "../artist/pins";
import {
  eventTitleKey,
  findPlacedEvents,
  platformEventSearch,
  sameEvent,
  type EventSearch,
  type PlacedEvent,
} from "./search";
import { endOfDay, localDay, nextAtHour, startOfDay } from "./zoned";

/**
 * The daily event finder. An admin sets up a watch (model EventWatch): an organization, an area and what
 * to look for. Every day, at `runHour` in the area's time zone, the worker:
 *
 *  1. asks Gemini (with Google Search) for upcoming events in the area, and places each exactly
 *     with Google Maps (search.ts);
 *  2. skips events outside the area, events it already pinned for the organization (FoundEvent, kept
 *     even after the pin is deleted), and spots where the organization already has a pin that day;
 *  3. for each new event (at most `maxPinsPerRun`), creates the organization's event and a live event
 *     pin at the venue, shown from now until the end of the event's last day.
 *
 * Nothing is kept in memory: a restart, or a worker that was down, catches up on its next look.
 */
type ServiceCtx = Pick<Context, "db" | "activity">;

/** Only events starting within this many days get a pin now; later ones are found nearer the time. */
export const LOOKAHEAD_DAYS = 45;
/** Events asked for per run (one search). */
const SEARCH_LIMIT = 25;
/** Fans collect within 75 m; the pin sits exactly on the venue. */
export const COLLECT_RADIUS_M = 75;
/** Another record of the organization's this close, on the same day with a similar title, is the same event. */
const SAME_EVENT_M = 300;
/** A pin of the organization's this close, ending on the event's days, already covers it. */
const ALREADY_PINNED_M = 75;
/** A failed run (search or Google down) is tried again this soon. */
const RETRY_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
const ALL_EVENTS = "events, festivals, markets, concerts, fairs and family activities";

export type RunSummary = {
  at: string;
  found: number;
  upcoming: number;
  placed: number;
  outside: number;
  duplicates: number;
  overLimit: number;
  /** Events that couldn't be pinned (a bad link, an odd title…); the rest still were. */
  failed: number;
  pinned: number;
  pins: { title: string; startDate: string; endDate: string; venue?: string }[];
  error?: string;
};

/** The key that makes one event one row per organization: simplified title, start day, ~100 m spot. */
export function fingerprint(e: { title: string; startDate: string; lat: number; lng: number }) {
  return `${eventTitleKey(e.title)}|${e.startDate}|${e.lat.toFixed(3)},${e.lng.toFixed(3)}`;
}

const degBox = (lat: number, metres: number) => ({
  dLat: metres / 111_320,
  dLng: metres / (111_320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180))),
});

/** Already pinned for this organization: an earlier record of the same event, or a pin covering it. */
async function alreadyCovered(
  db: ServiceCtx["db"],
  watch: EventWatch,
  e: PlacedEvent,
  key: string,
): Promise<boolean> {
  const start = new Date(`${e.startDate}T00:00:00Z`);
  const near = degBox(e.lat, SAME_EVENT_M);
  const records = await db.foundEvent.findMany({
    where: {
      organizationId: watch.organizationId,
      startDate: {
        gte: new Date(start.getTime() - DAY_MS),
        lte: new Date(start.getTime() + 2 * DAY_MS),
      },
      latitude: { gte: e.lat - near.dLat, lte: e.lat + near.dLat },
      longitude: { gte: e.lng - near.dLng, lte: e.lng + near.dLng },
    },
    select: {
      fingerprint: true,
      title: true,
      startDate: true,
      gPlaceId: true,
      latitude: true,
      longitude: true,
    },
  });
  const same = records.some(
    (r) =>
      r.fingerprint === key ||
      (sameEvent(
        { title: r.title, startDate: localDay(r.startDate, watch.timeZone) },
        { title: e.title, startDate: e.startDate },
      ) &&
        ((e.gPlaceId && r.gPlaceId === e.gPlaceId) ||
          metresBetween(r.latitude, r.longitude, e.lat, e.lng) <= SAME_EVENT_M)),
  );
  if (same) return true;

  // A pin the organization already has here (made by hand, or by the map agent) for the event's days.
  const pin = degBox(e.lat, ALREADY_PINNED_M);
  const covering = await db.pin.findFirst({
    where: {
      organizationId: watch.organizationId,
      isHidden: false,
      endsAt: {
        gte: startOfDay(e.startDate, watch.timeZone),
        lte: endOfDay(e.endDate, watch.timeZone),
      },
      latitude: { gte: e.lat - pin.dLat, lte: e.lat + pin.dLat },
      longitude: { gte: e.lng - pin.dLng, lte: e.lng + pin.dLng },
    },
    select: { id: true },
  });
  return Boolean(covering);
}

/** The pin's text: the event's description, then its dates and venue. */
function describe(e: PlacedEvent): string {
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const d = (day: string) => when.format(new Date(`${day}T12:00:00Z`));
  const dates = e.startDate === e.endDate ? d(e.startDate) : `${d(e.startDate)} – ${d(e.endDate)}`;
  return [e.description, `${dates}${e.displayAddress ? ` · ${e.displayAddress}` : ""}`]
    .filter(Boolean)
    .join("\n\n");
}

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/**
 * The record that stops an event being pinned twice, then the organization's event and its live pin. The
 * record goes first (unique per organization and fingerprint), so two runs can't both pin it; if making
 * the pin fails the record is removed again, so a later run can try.
 */
async function pinEvent(
  ctx: ServiceCtx,
  watch: EventWatch,
  e: PlacedEvent,
  key: string,
  now: Date,
): Promise<string | null> {
  const endsAt = endOfDay(e.endDate, watch.timeZone);
  const startsAt = startOfDay(e.startDate, watch.timeZone);
  let record: { id: string };
  try {
    record = await ctx.db.foundEvent.create({
      data: {
        watchId: watch.id,
        organizationId: watch.organizationId,
        fingerprint: key,
        title: e.title,
        startDate: startsAt,
        endDate: endsAt,
        venueName: e.venueName ?? null,
        address: e.displayAddress || null,
        latitude: e.lat,
        longitude: e.lng,
        gPlaceId: e.gPlaceId ?? null,
        url: e.url ?? null,
      },
      select: { id: true },
    });
  } catch (error) {
    // Another run recorded this event first.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      return null;
    throw error;
  }
  try {
    const title = clip(e.title, 100);
    const text = describe(e);
    const organization = { id: watch.organizationId };
    const { eventId } = await createEvent(ctx, organization, {
      title,
      description: clip(text, 4000),
      startsAt,
      endsAt,
      venueName: e.venueName ? clip(e.venueName, 100) : null,
      address: e.displayAddress ? clip(e.displayAddress, 200) : null,
      latitude: e.lat,
      longitude: e.lng,
      link: e.url ?? null,
      linkLabel: e.url ? "Event page" : null,
    });
    const { pinId } = await createPin(
      ctx,
      organization,
      {
        title: title.length < 3 ? `${title}   `.slice(0, 3) : title,
        description: clip(text, 2000),
        link: e.url ?? null,
        type: "EVENT",
        visibility: "PUBLIC",
        reward: { kind: "NONE" },
        claimLimit: watch.claimLimit,
        // Shown from when it's found until the end of the event's last day.
        startsAt: now,
        endsAt,
        latitude: e.lat,
        longitude: e.lng,
        radiusMeters: COLLECT_RADIUS_M,
        spotCount: 1,
        autoCollect: watch.autoCollect,
        isMultiSpot: false,
        eventId,
        layerId: watch.layerId,
      },
      now,
      // Exactly at the venue (never scattered), live without review: the admin chose that.
      { spots: [{ latitude: e.lat, longitude: e.lng }], maxRadius: MAX_RADIUS_METERS },
    );
    await ctx.db.foundEvent.update({ where: { id: record.id }, data: { pinId, eventId } });
    return pinId;
  } catch (error) {
    await ctx.db.foundEvent.delete({ where: { id: record.id } }).catch(() => undefined);
    throw error;
  }
}

export type RunOptions = {
  now?: Date;
  jobId?: string;
  /** "Run now": runs a paused watch too, and leaves its daily time alone. */
  force?: boolean;
  /** The search to use; the platform's by default (tests give their own). */
  search?: EventSearch;
};

/** One run of a watch: search, filter, pin. Records the summary and the next run time. */
export async function runWatch(
  ctx: ServiceCtx,
  watchId: string,
  opts: RunOptions = {},
): Promise<RunSummary | { skipped: string }> {
  const now = opts.now ?? new Date();
  const watch = await ctx.db.eventWatch.findUnique({
    where: { id: watchId },
    include: { organization: { select: { userId: true, status: true } } },
  });
  if (!watch) return { skipped: "watch not found" };
  if (!watch.active && !opts.force) return { skipped: "watch paused" };
  if (watch.organization.status !== "APPROVED") return { skipped: "organization isn't approved" };

  const summary: RunSummary = {
    at: now.toISOString(),
    found: 0,
    upcoming: 0,
    placed: 0,
    outside: 0,
    duplicates: 0,
    overLimit: 0,
    failed: 0,
    pinned: 0,
    pins: [],
  };

  try {
    const search =
      opts.search ??
      platformEventSearch(ctx.db, { userId: watch.organization.userId, jobId: opts.jobId });
    const query = watch.interests.length ? watch.interests.join(", ") : ALL_EVENTS;
    const result = await findPlacedEvents(
      search,
      query,
      watch.areaName,
      SEARCH_LIMIT,
      LOOKAHEAD_DAYS,
    );
    summary.found = result.found;
    summary.upcoming = result.upcoming;
    summary.placed = result.events.length;

    // Soonest first, so the daily limit keeps the events that matter now.
    const events = [...result.events].sort((a, b) => a.startDate.localeCompare(b.startDate));
    for (const e of events) {
      if (metresBetween(watch.latitude, watch.longitude, e.lat, e.lng) > watch.radiusKm * 1000) {
        summary.outside++;
        continue;
      }
      const key = fingerprint(e);
      if (await alreadyCovered(ctx.db, watch, e, key)) {
        summary.duplicates++;
        continue;
      }
      // Over the limit: not recorded, so a later run can still pin it.
      if (summary.pinned >= watch.maxPinsPerRun) {
        summary.overLimit++;
        continue;
      }
      let pinId: string | null;
      try {
        pinId = await pinEvent(ctx, watch, e, key, now);
      } catch {
        // One event the pin rules refuse must not stop the others.
        summary.failed++;
        continue;
      }
      if (!pinId) {
        summary.duplicates++;
        continue;
      }
      summary.pinned++;
      summary.pins.push({
        title: e.title,
        startDate: e.startDate,
        endDate: e.endDate,
        venue: e.venueName ?? e.displayAddress,
      });
    }
  } catch (error) {
    summary.error = error instanceof Error ? error.message : String(error);
  }

  await ctx.db.eventWatch.update({
    where: { id: watch.id },
    data: {
      lastRunAt: now,
      lastRunSummary: summary as unknown as Prisma.InputJsonValue,
      // A "Run now" doesn't move the daily run; a failed search tries again in an hour.
      ...(opts.force
        ? {}
        : {
            nextRunAt: summary.error
              ? new Date(now.getTime() + RETRY_MS)
              : nextAtHour(now, watch.timeZone, watch.runHour),
          }),
    },
  });
  return summary;
}

/** Every active watch whose run is due. One failing doesn't stop the others. */
export async function runDueWatches(ctx: ServiceCtx, now = new Date(), jobId?: string) {
  const due = await ctx.db.eventWatch.findMany({
    where: { active: true, nextRunAt: { lte: now } },
    select: { id: true },
    orderBy: { nextRunAt: "asc" },
    take: 50,
  });
  const out = { checked: due.length, pinned: 0, failed: 0, errors: [] as string[] };
  for (const { id } of due) {
    const result = await runWatch(ctx, id, { now, jobId });
    if ("pinned" in result) {
      out.pinned += result.pinned;
      if (result.error) {
        out.failed++;
        out.errors.push(`${id}: ${result.error}`);
      }
    }
  }
  return out;
}
