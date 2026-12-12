import { describe, expect, it } from "vitest";

import type { Db } from "@actiontokens/db";
import { newMapDoc, type StyleSpecification } from "@actiontokens/map-style";

import { editAccess, loadMapForEdit, resolveOwner } from "../services/maps/access";
import { usablePlan } from "../services/maps/ai";
import { customMaps } from "../services/maps/custom-maps";

type Row = Record<string, unknown>;

const style = { version: 8, sources: {}, layers: [] } as unknown as StyleSpecification;
const doc = newMapDoc("standard", { light: style, dark: structuredClone(style) });

/** A tiny in-memory stand-in for the tables these services touch. */
function fakeDb(
  maps: Row[],
  opts: { organizations?: Row[]; styleJobs?: Row[]; layers?: Row[] } = {},
) {
  const organizations = opts.organizations ?? [];
  const match = (row: Row, where: Row = {}) =>
    Object.entries(where).every(([k, v]) => {
      if (k === "NOT" || k === "published") return true;
      if (v && typeof v === "object" && "not" in v) return row[k] !== (v as Row).not;
      return row[k] === v;
    });
  const db = {
    organization: {
      findUnique: async ({ where }: { where: Row }) =>
        organizations.find((a) => match(a, where)) ?? null,
    },
    customMap: {
      findUnique: async ({ where }: { where: Row }) => maps.find((m) => m.id === where.id) ?? null,
      count: async ({ where }: { where: Row }) => maps.filter((m) => match(m, where)).length,
      create: async ({ data }: { data: Row }) => {
        const row = { id: `m${maps.length + 1}`, draftRev: 0, isLive: false, published: null, ...data };
        maps.push(row);
        return { id: row.id };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const hit = maps.filter((m) => match(m, where));
        for (const m of hit) {
          for (const [k, v] of Object.entries(data))
            m[k] = v && typeof v === "object" && "increment" in v ? (m[k] as number) + 1 : v;
        }
        return { count: hit.length };
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const m = maps.find((x) => x.id === where.id)!;
        Object.assign(m, data);
        return m;
      },
    },
    pinLayer: {
      findUnique: async ({ where }: { where: Row }) => {
        const l = (opts.layers ?? []).find((x) => x.id === where.id);
        if (!l) return null;
        return { ...l, design: maps.find((m) => m.layerId === l.id) ? { id: "d" } : null };
      },
    },
    mapStyleJob: {
      findUnique: async ({ where }: { where: Row }) =>
        (opts.styleJobs ?? []).find((j) => j.id === where.id) ?? null,
      findFirst: async () => null,
    },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  return db as unknown as Db;
}

const ctxFor = (db: Db, id: string, role = "USER") =>
  ({ db, session: { user: { id, role } } }) as never;

const organizations = [
  { id: "a1", userId: "u1", status: "APPROVED" },
  { id: "a2", userId: "u2", status: "APPROVED" },
];

describe("who may touch which map", () => {
  const maps = [
    { id: "mine", organizationId: "a1" },
    { id: "site", organizationId: null },
  ];
  const db = fakeDb(maps, { organizations });

  it("lets an organization edit their own map", async () => {
    expect(await editAccess(ctxFor(db, "u1"), { organizationId: "a1" })).toBe("owner");
    expect((await loadMapForEdit(ctxFor(db, "u1"), "mine")).viaAdmin).toBe(false);
  });

  it("hides other organizations' maps and the site's from an organization", async () => {
    await expect(loadMapForEdit(ctxFor(db, "u2"), "mine")).rejects.toMatchObject({
      code: "RESOURCE_NOT_FOUND",
    });
    await expect(loadMapForEdit(ctxFor(db, "u1"), "site")).rejects.toMatchObject({
      code: "RESOURCE_NOT_FOUND",
    });
  });

  it("lets an admin edit any map, including the site's", async () => {
    expect((await loadMapForEdit(ctxFor(db, "boss", "ADMIN"), "mine")).viaAdmin).toBe(true);
    expect((await loadMapForEdit(ctxFor(db, "boss", "ADMIN"), "site")).viaAdmin).toBe(true);
  });

  it("only lets admins act for the site or another organization", async () => {
    await expect(resolveOwner(ctxFor(db, "u1"), "site")).rejects.toMatchObject({
      code: "AUTH_ADMIN_ONLY",
    });
    await expect(resolveOwner(ctxFor(db, "u1"), { organizationId: "a2" })).rejects.toMatchObject({
      code: "AUTH_ADMIN_ONLY",
    });
    expect(await resolveOwner(ctxFor(db, "boss", "ADMIN"), { organizationId: "a2" })).toMatchObject({
      organizationId: "a2",
    });
    expect(await resolveOwner(ctxFor(db, "u1"), "me")).toMatchObject({ organizationId: "a1" });
  });

  it("refuses an owner with no organization page", async () => {
    await expect(resolveOwner(ctxFor(db, "nobody"), "me")).rejects.toMatchObject({
      code: "AUTH_NOT_A_CREATOR",
    });
  });
});

describe("drafts and the live map", () => {
  it("saves a draft once, then refuses a stale revision unless forced", async () => {
    const maps: Row[] = [];
    const svc = customMaps(fakeDb(maps));
    const { id } = await svc.create(
      { organizationId: "a1" },
      { name: " Night ", doc, userId: "u1" },
    );
    expect(maps[0]).toMatchObject({ name: "Night", organizationId: "a1" });
    expect(await svc.saveDraft(id, { rev: 0, doc, userId: "u1" })).toEqual({ rev: 1 });
    await expect(svc.saveDraft(id, { rev: 0, doc, userId: "u2" })).rejects.toMatchObject({
      code: "RESOURCE_CONFLICT",
    });
    expect(await svc.saveDraft(id, { rev: 0, doc, userId: "u2", force: true })).toEqual({
      rev: 2,
    });
  });

  it("makes one live map per owner, and only a published one", async () => {
    const maps: Row[] = [
      { id: "a", organizationId: "a1", published: { light: {} }, isLive: true },
      { id: "b", organizationId: "a1", published: { light: {} }, isLive: false },
      { id: "c", organizationId: "a1", published: null, isLive: false },
    ];
    const svc = customMaps(fakeDb(maps));
    await expect(svc.setLive("c", true)).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await svc.setLive("b", true);
    expect(maps.map((m) => m.isLive)).toEqual([false, true, false]);
    await svc.setLive("b", false);
    expect(maps[1]!.isLive).toBe(false);
  });
});

describe("running a reviewed plan", () => {
  const plan = (over: Row = {}) => ({
    id: "p1",
    userId: "u1",
    status: "SUCCEEDED",
    createdAt: new Date(),
    payload: { mode: "plan", mapId: "m1", theme: "light", prompt: "night look" },
    ...over,
  });

  it("returns the planned request for the person's own recent plan", async () => {
    const db = fakeDb([], { styleJobs: [plan()] });
    expect(await usablePlan(db, "u1", "p1", "m1", "light")).toBe("night look");
  });

  it("refuses someone else's plan, another map or theme, a stale plan, or one still running", async () => {
    const cases: Row[] = [
      { userId: "u2" },
      { payload: { mode: "plan", mapId: "other", theme: "light", prompt: "x" } },
      { payload: { mode: "plan", mapId: "m1", theme: "dark", prompt: "x" } },
      { createdAt: new Date(Date.now() - 2 * 60 * 60_000) },
      { status: "RUNNING" },
    ];
    for (const over of cases) {
      const db = fakeDb([], { styleJobs: [plan(over)] });
      await expect(usablePlan(db, "u1", "p1", "m1", "light")).rejects.toMatchObject({
        code: "RESOURCE_NOT_FOUND",
      });
    }
  });
});

describe("layer designs", () => {
  const layers = [
    { id: "l1", organizationId: "a1" },
    { id: "l2", organizationId: "a2" },
  ];

  it("makes a design for the organization's own layer, one per layer", async () => {
    const maps: Row[] = [];
    const svc = customMaps(fakeDb(maps, { layers }));
    await svc.create({ organizationId: "a1" }, { name: "Food", doc, userId: "u1", layerId: "l1" });
    expect(maps[0]).toMatchObject({ layerId: "l1", organizationId: "a1" });
    await expect(
      svc.create({ organizationId: "a1" }, { name: "Again", doc, userId: "u1", layerId: "l1" }),
    ).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("refuses another organization's layer", async () => {
    const svc = customMaps(fakeDb([], { layers }));
    await expect(
      svc.create({ organizationId: "a1" }, { name: "x", doc, userId: "u1", layerId: "l2" }),
    ).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
  });

  it("never makes a layer's design the base look", async () => {
    const maps: Row[] = [
      { id: "d", organizationId: "a1", layerId: "l1", published: { light: {} }, isLive: false },
    ];
    await expect(customMaps(fakeDb(maps)).setLive("d", true)).rejects.toMatchObject({
      code: "VALIDATION_FAILED",
    });
  });
});
