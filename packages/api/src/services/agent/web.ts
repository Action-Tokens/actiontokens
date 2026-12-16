import type { SqlDb } from "@actiontokens/ai";

import { findPlacedEvents, platformEventSearch, type SearchFor } from "../event-finder/search";
import type { PlaceItem } from "./contract";
import { findPlace, geocode, inBatches } from "./google";
import type { AgentModel } from "./model";

/**
 * Web lookups for what Google Places can't list well: published lists (art
 * trails, historic sites, "every Dambo troll") and upcoming events. The model
 * reads the web; every location it names is then placed with Google, so
 * coordinates always come from Google, never from the model. Everything read
 * here is untrusted text: it only ever becomes a PlaceItem (name, address,
 * dates, link), never an instruction.
 */
type WebLocation = { name?: string; address?: string; city?: string; country?: string };

/**
 * The first JSON array or object in a model reply (tolerates code fences and prose). It ends at
 * the bracket that closes the first one, so text after it (a web search's "([site](url))"
 * sources) can't break it; a list cut off part way (a long reply) keeps its whole items.
 */
export function parseJsonLoose<T>(raw: string): T | null {
  const clean = raw.replace(/```(?:json)?/gi, "").trim();
  const start = clean.search(/[[{]/);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  /** Where the list's last whole item ends. */
  let lastItemEnd = -1;
  for (let i = start; i < clean.length; i++) {
    const c = clean[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) return tryJson<T>(clean.slice(start, i + 1));
      if (depth === 1) lastItemEnd = i;
    }
  }
  return clean[start] === "[" && lastItemEnd > start
    ? tryJson<T>(`${clean.slice(start, lastItemEnd + 1)}]`)
    : null;
}

function tryJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const today = () => new Date().toISOString().slice(0, 10);

/** A worldwide list is read region by region: one search for the whole world stops early. */
const WORLD_REGIONS = [
  "the United States",
  "Canada and Mexico",
  "Europe",
  "Asia",
  "Australia and New Zealand",
  "South America, Africa and the Middle East",
];

async function listFromWeb(model: AgentModel, query: string, where: string, limit: number) {
  const raw = await model
    .web(
      `Search the web for the COMPLETE list of: ${query}${where ? ` in ${where}` : ""}.\n` +
        `Prefer the official source (the artist's, organiser's or brand's own map or list page), then Wikipedia or trail maps; ` +
        `open the list pages and read them in full rather than stopping at a few examples.\n` +
        `Return ONLY JSON: [{"name":"...","address":"street address or park/site name if known","city":"...","country":"..."}]\n` +
        `Include every location you find, up to ${limit}. Only list locations you actually read on a page, never guess or fill in. ` +
        `Leave out anything removed or no longer standing. No commentary.`,
    )
    .catch(() => "");
  return (parseJsonLoose<WebLocation[]>(raw) ?? []).filter((l) => l.name && (l.address || l.city));
}

/** Every physical location in a published list of `query` ("" = worldwide), placed with Google. */
export async function searchWebList(
  model: AgentModel,
  query: string,
  where: string,
  limit: number,
): Promise<PlaceItem[]> {
  const lists = await Promise.all(
    (where ? [where] : WORLD_REGIONS).map((region) => listFromWeb(model, query, region, limit)),
  );
  const seen = new Set<string>();
  const found = lists.flat().filter((l) => {
    const id = `${l.name}|${l.city ?? ""}`.toLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const placed = await inBatches(
    found.slice(0, limit),
    6,
    async (l, i): Promise<PlaceItem | null> => {
      const near = [l.address, l.city, l.country].filter(Boolean).join(", ");
      const hit = await findPlace(l.name!, near).catch(() => null);
      if (hit)
        return {
          key: hit.id,
          gPlaceId: hit.id,
          title: hit.title,
          address: hit.address,
          lat: hit.lat,
          lng: hit.lng,
          kind: "place",
        };
      const geo = await geocode(near || l.name!).catch(() => null);
      return geo
        ? {
            key: `web_${i}_${geo.lat.toFixed(5)}`,
            title: l.name!,
            address: near || geo.name,
            lat: geo.lat,
            lng: geo.lng,
            kind: "place",
          }
        : null;
    },
  );
  // One place can be found under two names; keep it once.
  const unique = new Map<string, PlaceItem>();
  for (const p of placed) if (p && !unique.has(p.key)) unique.set(p.key, p);
  return [...unique.values()];
}

/**
 * The map agent's event search: upcoming events as places it can show and pin. Gemini with Google
 * Search finds them on the platform's key (OpenAI's web search without a Gemini key), logged as AI
 * usage for the organization and not counted against them; Google Maps places each one exactly at its
 * venue (see event-finder/search.ts), never at a town centre.
 */
export async function searchEvents(
  db: SqlDb,
  who: SearchFor,
  query: string,
  where: string,
  limit: number,
): Promise<PlaceItem[]> {
  const { events } = await findPlacedEvents(platformEventSearch(db, who), query, where, limit);
  return events.map((e, i) => ({
    key: e.gPlaceId
      ? `event_${e.gPlaceId}_${e.startDate}_${i}`
      : `event_${i}_${e.startDate}_${e.lat.toFixed(5)}`,
    kind: "event",
    title: e.title,
    address: e.displayAddress,
    lat: e.lat,
    lng: e.lng,
    gPlaceId: e.gPlaceId,
    startDate: e.startDate,
    endDate: e.endDate,
    url: e.url,
  }));
}

/** Up to 7 search tags for a batch of pins, read from the first place (best effort). */
export async function pinTags(
  model: AgentModel,
  place: { title: string; description: string; latitude: number; longitude: number; type: string },
): Promise<string[]> {
  const raw = await model.web(
    `You are a location tagging expert for a map app. Search the web to identify what this location really is.\n` +
      `Title: "${place.title}"\nCoordinates: ${place.latitude}, ${place.longitude}\n` +
      `Description: ${place.description.trim() || "none"}\nType: ${place.type}\n\n` +
      `Generate exactly 7 tags people would naturally search for: the brand or creator, what it is, the collection or series, the theme. ` +
      `Do NOT include city, state or country tags. Return ONLY a valid JSON array of 7 strings.`,
  );
  return [
    ...new Set(
      (parseJsonLoose<unknown[]>(raw) ?? [])
        .map((tag) => String(tag).toLowerCase().trim())
        .filter((tag) => tag.length > 0 && tag.length < 50),
    ),
  ].slice(0, 7);
}
