# Event finder

Admins set up a daily event search for an organization and an area (Admin → Event finder). Every day the
worker finds upcoming events there and drops a **live event pin** for the organization at each venue. The
same event is never pinned twice. Ported from Wadzzo.

## What happens each day

1. **When.** The worker enqueues `event.finder` every 15 minutes (`apps/worker/src/schedule.ts`);
   it runs each watch whose `nextRunAt` has come: once a day at `runHour` in the watch's
   `timeZone`. "Run now" runs one at once (also while paused) without moving its daily time. A
   failed search tries again in an hour.
2. **Find.** One Gemini call with Google Search (platform `GEMINI_API_KEY`; the platform OpenAI web
   search if there is none) for up to 25 events in `areaName`, starting within 45 days
   (`services/event-finder/search.ts`). The interests are the query; none means all kinds of
   events. Logged in AI usage as `agent.events` against the organization's account, never counted against
   their free allowance.
3. **Place exactly.** Google Maps: the street address when it geocodes to a spot (not a whole town
   or street), else the venue by name (Places) if it is in the event's town. Never the model's
   coordinates, never a town centre. Answers are cached 30 days (GeoCache).
4. **Skip.** Events outside `radiusKm` of the area's centre; events already pinned for the organization
   (`FoundEvent`: same fingerprint, or same day + within 300 m + similar title); spots where the
   organization already has a pin within 75 m ending on the event's days; anything past `maxPinsPerRun`
   (soonest first; the rest wait for the next run).
5. **Pin** (`services/event-finder/run.ts`): a `FoundEvent` record first (unique per organization and
   fingerprint, so two runs can't both pin it), then the organization's `Event` and an `EVENT` pin made
   with `createPin`: **approved** (no review), shown from now until the end of the event's last day
   in the area's time zone, one spot exactly at the venue, radius 75 m, `claimLimit` (0 =
   unlimited), the watch's layer. If the pin can't be made the record is removed so a later run can
   try again.
6. **Summary.** `lastRunSummary` (found, pinned, duplicates, outside, left for tomorrow, the new
   pins) is shown on the admin card.

Records stay when a pin is deleted, so a deleted event never comes back. Each date of a recurring
event (a weekly market) is its own event and pin. Watches of an organization who isn't approved are
skipped.

## Who can do what

Admins only (`routers/admin` → `eventFinder`). Every change is in the activity log. The area's
centre is looked up from its name when a watch is saved.

## Deploying

1. Run migration `20261214100000_event_finder` (two new tables; nothing existing changes).
2. Deploy the worker with `GEMINI_API_KEY` and `GOOGLE_MAP_API_KEY` set, then the portal.

## Cost

Per watch per day: one Gemini call (5,000 Google searches a month free on Gemini 3 models, then
about $14 per 1,000) plus Google Maps lookups for venues not seen in the last 30 days.

## The map assistant

The assistant's "search events" tool uses the same search and exact placement
(`searchEvents` in `services/agent/web.ts`), so its event cards sit on real venues too. Logged as
`agent.events` for the organization, not counted against their allowance.
