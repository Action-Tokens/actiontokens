import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@actiontokens/db";

const google = vi.hoisted(() => ({ geocode: vi.fn(), findVenue: vi.fn() }));
const pins = vi.hoisted(() => ({ createPin: vi.fn(), createEvent: vi.fn() }));
vi.mock("../services/agent/google", () => google);
vi.mock("../services/artist/pins", () => ({
  createPin: pins.createPin,
  MAX_RADIUS_METERS: 5000,
}));
vi.mock("../services/artist/events", () => ({ createEvent: pins.createEvent }));

import { fingerprint, runDueWatches, runWatch } from "../services/event-finder/run";
import {
  eventTitleKey,
  findPlacedEvents,
  locateEvent,
  sameEvent,
  uniqueEvents,
} from "../services/event-finder/search";

const box = (lat: number, lng: number, km: number) => ({
  south: lat - km / 222,
  north: lat + km / 222,
  west: lng - km / 222,
  east: lng + km / 222,
});
const street = (lat: number, lng: number, km = 0.1) => ({
  name: "1 Main St, Davenport, IA",
  lat,
  lng,
  box: box(lat, lng, km),
});

const now = new Date("2026-12-14T12:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString().slice(0, 10);

describe("placing an event", () => {
  beforeEach(() => vi.resetAllMocks());

  it("uses the street address when Google places it exactly", async () => {
    google.geocode.mockResolvedValueOnce(street(41.52, -90.57));
    await expect(locateEvent({ address: "1 Main St, Davenport, IA" })).resolves.toEqual({
      lat: 41.52,
      lng: -90.57,
      address: "1 Main St, Davenport, IA",
    });
    expect(google.findVenue).not.toHaveBeenCalled();
  });

  it("falls back to the venue by name when the address is only a town", async () => {
    google.geocode.mockResolvedValueOnce(street(41.52, -90.57, 12));
    google.findVenue.mockResolvedValueOnce({
      id: "g1",
      title: "Fairgrounds",
      address: "2 Fair Rd",
      lat: 41.53,
      lng: -90.58,
    });
    await expect(
      locateEvent({ address: "Davenport, IA", venueName: "Fairgrounds" }),
    ).resolves.toEqual({ lat: 41.53, lng: -90.58, address: "2 Fair Rd", gPlaceId: "g1" });
  });

  it("never pins the middle of a town, or a venue of the same name far away", async () => {
    google.geocode.mockResolvedValue(street(41.52, -90.57, 12));
    await expect(locateEvent({ address: "Davenport, IA" })).resolves.toBeNull();
    google.findVenue.mockResolvedValueOnce({ id: "g2", title: "Fairgrounds", lat: 43, lng: -91 });
    await expect(
      locateEvent({ address: "Davenport, IA", venueName: "Fairgrounds" }),
    ).resolves.toBeNull();
  });
});

describe("telling events apart", () => {
  it("simplifies titles", () => {
    expect(eventTitleKey("The 2026 Annual Summer Jazz Fest!")).toBe("summer jazz fest");
  });

  it("treats one title holding the other, on one day, as the same event", () => {
    expect(
      sameEvent(
        { title: "Summer Jazz Fest", startDate: "2026-12-20" },
        { title: "Summer Jazz Fest: Day 1", startDate: "2026-12-20" },
      ),
    ).toBe(true);
    expect(
      sameEvent(
        { title: "Summer Jazz Fest", startDate: "2026-12-20" },
        { title: "Summer Jazz Fest", startDate: "2026-12-21" },
      ),
    ).toBe(false);
  });

  it("keeps each event once, up to the limit", () => {
    const events = [
      { title: "Farmers Market", startDate: "2026-12-20" },
      { title: "The Farmers Market", startDate: "2026-12-20" },
      { title: "Craft Fair", startDate: "2026-12-21" },
      { title: "Book Sale", startDate: "2026-12-22" },
    ];
    expect(uniqueEvents(events, 2).map((e) => e.title)).toEqual(["Farmers Market", "Craft Fair"]);
  });

  it("gives the same event the same fingerprint, a street away or not", () => {
    const a = { title: "Jazz Fest", startDate: "2026-12-20", lat: 41.5201, lng: -90.5701 };
    expect(fingerprint(a)).toBe(fingerprint({ ...a, title: "The Jazz Fest 2026", lat: 41.5204 }));
    expect(fingerprint(a)).not.toBe(fingerprint({ ...a, lat: 41.53 }));
  });
});

describe("the search", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    google.geocode.mockResolvedValue(street(41.52, -90.57));
  });

  it("keeps upcoming events with real dates, placed exactly, and drops dead links", async () => {
    const reply = JSON.stringify([
      {
        title: "Good",
        startDate: day(3),
        endDate: day(3),
        address: "1 Main St",
        url: "https://e.test/a",
      },
      { title: "Past", startDate: day(-5), endDate: day(-4), address: "1 Main St" },
      { title: "Too far out", startDate: day(90), endDate: day(90), address: "1 Main St" },
      { title: "No dates", address: "1 Main St" },
      {
        title: "Redirect",
        startDate: day(4),
        endDate: day(4),
        address: "9 Main St",
        url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/x",
      },
    ]);
    const out = await findPlacedEvents(async () => reply, "events", "Davenport, IA", 25, 45);
    expect(out.found).toBe(5);
    expect(out.upcoming).toBe(2);
    expect(out.events.map((e) => e.title)).toEqual(["Good", "Redirect"]);
    expect(out.events[0]).toMatchObject({ url: "https://e.test/a", lat: 41.52 });
    expect(out.events[1]!.url).toBeUndefined();
  });

  it("copes with a reply that isn't JSON", async () => {
    const out = await findPlacedEvents(async () => "Sorry, nothing.", "events", "x", 25);
    expect(out).toEqual({ found: 0, upcoming: 0, events: [] });
  });
});

/* ── running a watch ─────────────────────────────────────────────────────── */

type Row = Record<string, unknown>;

function setup(over: { watch?: Row; found?: Row[]; covering?: Row | null } = {}) {
  const watch = {
    id: "w1",
    organizationId: "a1",
    areaName: "Davenport, IA",
    latitude: 41.52,
    longitude: -90.57,
    radiusKm: 30,
    interests: [],
    maxPinsPerRun: 10,
    timeZone: "America/Chicago",
    runHour: 6,
    claimLimit: 0,
    autoCollect: false,
    layerId: "l1",
    active: true,
    organization: { userId: "u1", status: "APPROVED" },
    ...over.watch,
  };
  const db = {
    eventWatch: {
      findUnique: vi.fn().mockResolvedValue(watch),
      findMany: vi.fn().mockResolvedValue([{ id: "w1" }]),
      update: vi.fn().mockResolvedValue({}),
    },
    foundEvent: {
      findMany: vi.fn().mockResolvedValue(over.found ?? []),
      create: vi.fn().mockResolvedValue({ id: "f1" }),
      update: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    pin: { findFirst: vi.fn().mockResolvedValue(over.covering ?? null) },
  };
  const ctx = { db, activity: { set: vi.fn() } } as never;
  return { ctx, db };
}

const venue = (n: number, over: Row = {}) => ({
  title: `Event ${n}`,
  startDate: day(n),
  endDate: day(n),
  venueName: `Hall ${n}`,
  address: `${n} Main St, Davenport, IA`,
  ...over,
});

describe("running a watch", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // Every address lands exactly, a few hundred metres apart.
    google.geocode.mockImplementation(async (address: string) => {
      const n = Number(address.split(" ")[0]) || 1;
      return street(41.52 + n * 0.01, -90.57);
    });
    pins.createEvent.mockResolvedValue({ eventId: "e1" });
    pins.createPin.mockResolvedValue({ pinId: "p1" });
  });

  it("pins a new event live, exactly at the venue, and remembers it", async () => {
    const { ctx, db } = setup();
    const summary = await runWatch(ctx, "w1", {
      now,
      search: async () =>
        JSON.stringify([venue(2, { description: "Live music.", url: "https://e.test" })]),
    });
    expect(summary).toMatchObject({ found: 1, placed: 1, pinned: 1, duplicates: 0, outside: 0 });
    const [, organization, input, at, drop] = pins.createPin.mock.calls[0]!;
    expect(organization).toEqual({ id: "a1" });
    expect(input).toMatchObject({
      type: "EVENT",
      visibility: "PUBLIC",
      claimLimit: 0,
      radiusMeters: 75,
      spotCount: 1,
      eventId: "e1",
      layerId: "l1",
      reward: { kind: "NONE" },
    });
    // Shown from now until the end of the event's last day (local), at the exact spot.
    expect(input.startsAt).toEqual(now);
    expect(input.endsAt.getTime()).toBeGreaterThan(new Date(`${day(2)}T12:00:00Z`).getTime());
    expect(at).toEqual(now);
    expect(input.latitude).toBeCloseTo(41.54, 6);
    expect(drop.spots[0].latitude).toBeCloseTo(41.54, 6);
    expect(drop.spots).toHaveLength(1);
    expect(db.foundEvent.update).toHaveBeenCalledWith({
      where: { id: "f1" },
      data: { pinId: "p1", eventId: "e1" },
    });
    // The daily run moves to tomorrow's hour.
    const next = db.eventWatch.update.mock.calls[0]![0].data.nextRunAt as Date;
    expect(next.getTime()).toBeGreaterThan(now.getTime());
    expect(next.getTime() - now.getTime()).toBeLessThanOrEqual(24 * 3_600_000);
  });

  it("skips events outside the radius, ones already pinned, and spots already covered", async () => {
    const e = venue(2);
    const far = venue(30, { title: "Far away" });
    const known = venue(3, { title: "Known" });
    const { ctx } = setup({
      watch: { radiusKm: 5 },
      found: [
        {
          fingerprint: "x",
          title: "Known",
          startDate: new Date(`${day(3)}T06:00:00Z`),
          gPlaceId: null,
          latitude: 41.55,
          longitude: -90.57,
        },
      ],
      covering: null,
    });
    const summary = await runWatch(ctx, "w1", {
      now,
      search: async () => JSON.stringify([e, far, known]),
    });
    expect(summary).toMatchObject({ outside: 1, duplicates: 1, pinned: 1 });
    expect(pins.createPin).toHaveBeenCalledTimes(1);

    const covered = setup({ covering: { id: "hand-made" } });
    const again = await runWatch(covered.ctx, "w1", {
      now,
      search: async () => JSON.stringify([e]),
    });
    expect(again).toMatchObject({ duplicates: 1, pinned: 0 });
  });

  it("pins the soonest first and leaves the rest for tomorrow", async () => {
    const { ctx } = setup({ watch: { maxPinsPerRun: 1 } });
    const summary = await runWatch(ctx, "w1", {
      now,
      search: async () => JSON.stringify([venue(5), venue(2)]),
    });
    expect(summary).toMatchObject({ pinned: 1, overLimit: 1 });
    expect((summary as { pins: { title: string }[] }).pins[0]!.title).toBe("Event 2");
  });

  it("counts an event another run pinned first as a duplicate", async () => {
    const { ctx, db } = setup();
    db.foundEvent.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "7" }),
    );
    const summary = await runWatch(ctx, "w1", {
      now,
      search: async () => JSON.stringify([venue(2)]),
    });
    expect(summary).toMatchObject({ duplicates: 1, pinned: 0 });
    expect(pins.createPin).not.toHaveBeenCalled();
  });

  it("forgets the record when the pin can't be made, and still pins the others", async () => {
    const { ctx, db } = setup();
    pins.createPin.mockRejectedValueOnce(new Error("nope"));
    const summary = await runWatch(ctx, "w1", {
      now,
      search: async () => JSON.stringify([venue(2), venue(3)]),
    });
    expect(summary).toMatchObject({ failed: 1, pinned: 1 });
    expect(summary).not.toHaveProperty("error");
    expect(db.foundEvent.delete).toHaveBeenCalledWith({ where: { id: "f1" } });
  });

  it("tries a failed search again in an hour", async () => {
    const { ctx, db } = setup();
    const summary = await runWatch(ctx, "w1", {
      now,
      search: async () => {
        throw new Error("Gemini is down");
      },
    });
    expect(summary).toMatchObject({ error: "Gemini is down" });
    expect(db.eventWatch.update.mock.calls[0]![0].data).toMatchObject({
      nextRunAt: new Date(now.getTime() + 3_600_000),
    });
  });

  it("'Run now' runs a paused watch and leaves the daily time alone", async () => {
    const { ctx, db } = setup({ watch: { active: false } });
    expect(await runWatch(ctx, "w1", { now, search: async () => "[]" })).toEqual({
      skipped: "watch paused",
    });
    await runWatch(ctx, "w1", { now, force: true, search: async () => "[]" });
    expect(db.eventWatch.update.mock.calls[0]![0].data).not.toHaveProperty("nextRunAt");
  });

  it("leaves a watch alone when its organization isn't approved", async () => {
    const { ctx } = setup({ watch: { organization: { userId: "u1", status: "BANNED" } } });
    expect(await runWatch(ctx, "w1", { now, search: async () => "[]" })).toEqual({
      skipped: "organization isn't approved",
    });
  });

  it("runs every due watch and reports the failures", async () => {
    const { ctx } = setup();
    const out = await runDueWatches(ctx, now);
    // No search is injected here, so the platform's runs and fails (no key in tests).
    expect(out).toMatchObject({ checked: 1, failed: 1 });
  });
});
