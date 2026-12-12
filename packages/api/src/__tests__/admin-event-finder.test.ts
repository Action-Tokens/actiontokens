import { beforeEach, describe, expect, it, vi } from "vitest";

const google = vi.hoisted(() => ({ geocode: vi.fn(), findVenue: vi.fn() }));
vi.mock("../services/agent/google", () => google);

import {
  removeWatch,
  runWatchNow,
  saveWatch,
  setWatchActive,
} from "../services/admin/event-finder";

const input = {
  organizationId: "a1",
  areaName: "Davenport, IA",
  radiusKm: 25,
  interests: ["Jazz", "jazz", "markets"],
  maxPinsPerRun: 10,
  runHour: 6,
  timeZone: "America/Chicago",
  claimLimit: 0,
  autoCollect: false,
  active: true,
};

function setup(over: { organization?: unknown; layer?: unknown; watch?: unknown } = {}) {
  const db = {
    organization: {
      findUnique: vi
        .fn()
        .mockResolvedValue("organization" in over ? over.organization : { id: "a1", status: "APPROVED" }),
    },
    pinLayer: { findFirst: vi.fn().mockResolvedValue("layer" in over ? over.layer : { id: "l1" }) },
    eventWatch: {
      create: vi.fn().mockResolvedValue({ id: "w1" }),
      update: vi.fn().mockResolvedValue({ id: "w1" }),
      delete: vi.fn().mockResolvedValue({}),
      findUnique: vi
        .fn()
        .mockResolvedValue(
          "watch" in over ? over.watch : { id: "w1", organizationId: "a1", areaName: "x" },
        ),
    },
    job: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: "j1" }),
    },
  };
  return { db, ctx: { db, activity: { set: vi.fn() } } as never };
}

describe("admin › event finder", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    google.geocode.mockResolvedValue({ name: "Davenport, IA", lat: 41.52, lng: -90.57, box: {} });
  });

  it("creates a watch at the area's centre, due now, with interests tidied", async () => {
    const { ctx, db } = setup();
    await expect(saveWatch(ctx, "admin1", input)).resolves.toEqual({ id: "w1" });
    const data = db.eventWatch.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({
      organizationId: "a1",
      createdById: "admin1",
      latitude: 41.52,
      longitude: -90.57,
      interests: ["jazz", "markets"],
      layerId: null,
    });
    expect(data.nextRunAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("uses the centre picked on the map instead of looking the name up", async () => {
    const { ctx, db } = setup();
    await saveWatch(ctx, "admin1", { ...input, latitude: 41.6, longitude: -90.5 });
    expect(google.geocode).not.toHaveBeenCalled();
    expect(db.eventWatch.create.mock.calls[0]![0].data).toMatchObject({
      latitude: 41.6,
      longitude: -90.5,
    });
  });

  it("refuses an organization who isn't approved, a layer that isn't theirs, and an unknown area", async () => {
    await expect(
      saveWatch(setup({ organization: { id: "a1", status: "BANNED" } }).ctx, "admin1", input),
    ).rejects.toMatchObject({ message: "Organization not found" });
    await expect(
      saveWatch(setup({ layer: null }).ctx, "admin1", { ...input, layerId: "other" }),
    ).rejects.toMatchObject({ message: "Layer not found" });
    google.geocode.mockResolvedValue(null);
    await expect(saveWatch(setup().ctx, "admin1", input)).rejects.toThrow(
      /Couldn't find that area/,
    );
  });

  it("changes, pauses, resumes and deletes a watch; an unknown one is not found", async () => {
    const { ctx, db } = setup();
    await saveWatch(ctx, "admin1", { ...input, id: "w1" });
    expect(db.eventWatch.update).toHaveBeenCalledTimes(1);
    await setWatchActive(ctx, { id: "w1", active: false });
    expect(db.eventWatch.update.mock.calls[1]![0].data).toEqual({ active: false });
    await setWatchActive(ctx, { id: "w1", active: true });
    expect(db.eventWatch.update.mock.calls[2]![0].data).toHaveProperty("nextRunAt");
    await removeWatch(ctx, "w1");
    expect(db.eventWatch.delete).toHaveBeenCalledWith({ where: { id: "w1" } });

    const missing = setup({ watch: null });
    await expect(removeWatch(missing.ctx, "nope")).rejects.toMatchObject({
      message: "Event search not found",
    });
    await expect(runWatchNow(missing.ctx, "nope")).rejects.toMatchObject({
      message: "Event search not found",
    });
  });
});
