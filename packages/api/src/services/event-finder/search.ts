import {
  defaultModel,
  platformKey,
  runAi,
  webSearchText,
  type AiCall,
  type SqlDb,
} from "@actiontokens/ai";

import { boxSpanKm, metresBetween } from "../agent/area";
import { findVenue, geocode } from "../agent/google";
import { parseJsonLoose } from "../agent/web";

/**
 * The event search behind the daily event finder: Gemini with Google Search (or the platform's
 * OpenAI web search) lists upcoming events, and Google Maps places each one exactly at its venue.
 * Everything the model reads is untrusted text: it only ever becomes a title, dates, an address and
 * a link, never an instruction, and coordinates never come from the model.
 */

/** An event as the web search found it, before it is placed on the map. */
export type WebEvent = {
  title?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  venueName?: string;
  address?: string;
  city?: string;
  url?: string;
};

/** A street address's result is exact when Google's view of it is this small (a town's is km wide). */
const EXACT_SPAN_KM = 2;
/** A venue found by name farther than this from the event's town is someone else's. */
const SAME_TOWN_M = 40_000;

export type EventSpot = { lat: number; lng: number; address?: string; gPlaceId?: string };

/**
 * Where to drop an event's pin, exactly, cheapest way first (every Google answer is cached, so a
 * venue is looked up once however many events it holds):
 *  1. the street address, when Google's geocoding places it exactly (not just the town or street);
 *  2. else the venue by name (a Places lookup), when it is in the event's town.
 * Never the centre of a town: an event with neither is left out.
 */
export async function locateEvent(e: WebEvent): Promise<EventSpot | null> {
  const street = e.address ? await geocode(e.address).catch(() => null) : null;
  if (street && boxSpanKm(street.box) <= EXACT_SPAN_KM)
    return { lat: street.lat, lng: street.lng, address: street.name };

  if (!e.venueName) return null;
  const venue = await findVenue(e.venueName, e.address ?? e.city ?? "").catch(() => null);
  if (!venue) return null;
  const town = street ?? (e.city ? await geocode(e.city).catch(() => null) : null);
  if (town && metresBetween(venue.lat, venue.lng, town.lat, town.lng) > SAME_TOWN_M) return null;
  return { lat: venue.lat, lng: venue.lng, address: venue.address, gPlaceId: venue.id };
}

/** A title simplified for spotting one event twice ("The 2026 Summer Jazz Fest!" → "summer jazz fest"). */
export function eventTitleKey(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(19|20)\d{2}\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|a|an|annual|\d+(st|nd|rd|th))\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The same event: it starts the same day and one title holds the other. */
export function sameEvent(a: WebEvent, b: WebEvent): boolean {
  if (a.startDate !== b.startDate) return false;
  const x = eventTitleKey(a.title ?? "");
  const y = eventTitleKey(b.title ?? "");
  return x === y || (x.length >= 6 && y.includes(x)) || (y.length >= 6 && x.includes(y));
}

/** Each event once (the first copy wins), up to `limit`. */
export function uniqueEvents(events: WebEvent[], limit: number): WebEvent[] {
  const out: WebEvent[] = [];
  for (const e of events) if (!out.some((o) => sameEvent(o, e))) out.push(e);
  return out.slice(0, limit);
}

/** Who a search runs for: its AI use is logged against the organization's account and the job. */
export type SearchFor = { userId: string; jobId?: string };

/**
 * Links Gemini cites go through Google's short-lived redirect (vertexaisearch…); they stop working
 * within days, so only an event's own page is kept.
 */
const keepableUrl = (u: string | undefined) =>
  u &&
  /^https?:\/\//i.test(u) &&
  !/vertexaisearch\.cloud\.google\.com|grounding-api-redirect/i.test(u)
    ? u
    : undefined;

const today = () => new Date().toISOString().slice(0, 10);

export function eventsPrompt(
  query: string,
  where: string,
  limit: number,
  on = today(),
  withinDays?: number,
): string {
  const until = withinDays ? ` and start within the next ${withinDays} days` : "";
  return (
    `Search Google for upcoming events: "${query}" in ${where}. Today is ${on}.\n` +
    `Look for up to ${limit} real events that start on or after today, or are still running today${until}. ` +
    `Check event listings, venue and town calendars, tourism and chamber of commerce pages, library and park pages, and ticket sites.\n` +
    `Return ONLY a JSON array, no commentary:\n` +
    `[{"title":"...","description":"one sentence","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD",` +
    `"venueName":"the venue's name","address":"full street address with town and state","city":"town, state","url":"the event's own page"}]\n` +
    `Rules: only events you actually found on a page, never guessed or filled in. Use the exact dates on the page ` +
    `(endDate = startDate for a one-day event). A recurring event (a weekly market) is one entry per date. ` +
    `Give the venue's street address whenever the page or the venue's listing has one. Leave out cancelled events ` +
    `and online-only events. Return [] if you find none.`
  );
}

/** Runs the search on the platform's key: Gemini when it has one, else OpenAI's web search. */
export type EventSearch = (prompt: string) => Promise<string>;

/**
 * The platform's search, logged as AI usage for the organization's account and never counted against
 * their allowance (an admin set the watch up).
 */
export function platformEventSearch(db: SqlDb, who: SearchFor): EventSearch {
  const provider = platformKey("gemini") ? "gemini" : "openai";
  return (prompt) =>
    runAi(
      db,
      {
        userId: who.userId,
        isAdmin: false,
        platformOnly: true,
        slot: "text",
        operation: "agent.events",
        jobId: who.jobId ?? null,
        provider,
        model: defaultModel(provider, "text"),
      },
      (ai: AiCall) => webSearchText(ai, prompt),
    );
}

/** The events the search listed, tidied (untrusted text, trimmed; dead redirect links dropped). */
async function findEvents(
  search: EventSearch,
  query: string,
  where: string,
  limit: number,
  withinDays?: number,
): Promise<WebEvent[]> {
  const raw = await search(eventsPrompt(query, where, limit, today(), withinDays));
  return (parseJsonLoose<WebEvent[]>(raw) ?? []).map((e) => ({
    title: e.title?.trim(),
    description: e.description?.trim() || undefined,
    startDate: e.startDate,
    endDate: e.endDate,
    venueName: e.venueName?.trim() || undefined,
    address: e.address?.trim() || undefined,
    city: e.city?.trim() || undefined,
    url: keepableUrl(e.url),
  }));
}

/** "Venue, street, town" without naming the venue twice (an address may start with it). */
function displayAddress(e: WebEvent): string {
  const rest = e.address ?? e.city;
  if (!e.venueName) return rest ?? "";
  if (!rest || rest.toLowerCase().startsWith(e.venueName.toLowerCase())) return rest ?? e.venueName;
  return `${e.venueName}, ${rest}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** An upcoming event placed exactly at its venue. */
export type PlacedEvent = WebEvent &
  EventSpot & { title: string; startDate: string; endDate: string; displayAddress: string };

/**
 * Upcoming events for `query` in `where`, each placed exactly at its venue. Events that have
 * ended, have no real dates, or can't be placed exactly are left out. `found` is how many the
 * search listed, `upcoming` how many were real and current.
 */
export async function findPlacedEvents(
  search: EventSearch,
  query: string,
  where: string,
  limit: number,
  /** Only events starting within this many days. */
  withinDays?: number,
): Promise<{ found: number; upcoming: number; events: PlacedEvent[] }> {
  const now = today();
  const last = withinDays
    ? new Date(Date.now() + withinDays * 86_400_000).toISOString().slice(0, 10)
    : undefined;
  const found = await findEvents(search, query, where, limit, withinDays);
  const events = uniqueEvents(
    found.filter(
      (e) =>
        e.title &&
        DAY.test(e.startDate ?? "") &&
        DAY.test(e.endDate ?? "") &&
        e.endDate! >= now &&
        e.endDate! >= e.startDate! &&
        (!last || e.startDate! <= last),
    ),
    limit,
  );

  const placed: (PlacedEvent | null)[] = [];
  // Six lookups at a time, as the Google quota likes.
  for (let i = 0; i < events.length; i += 6) {
    placed.push(
      ...(await Promise.all(
        events.slice(i, i + 6).map(async (e): Promise<PlacedEvent | null> => {
          const spot = await locateEvent(e);
          if (!spot) return null;
          return {
            ...e,
            ...spot,
            title: e.title!,
            startDate: e.startDate!,
            endDate: e.endDate!,
            displayAddress: displayAddress(e) || spot.address || "",
          };
        }),
      )),
    );
  }
  return {
    found: found.length,
    upcoming: events.length,
    events: placed.filter((p): p is PlacedEvent => p !== null),
  };
}
