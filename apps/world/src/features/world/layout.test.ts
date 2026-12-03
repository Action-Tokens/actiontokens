import { describe, expect, it } from "vitest";

import { CELL, HALF, landOf, onLot, STREET, toWorld } from "./layout";
import { placesOf, regionsOf } from "./regions";

describe("square layout", () => {
  it("puts plots on a square grid, negative cells too", () => {
    expect(toWorld(0, 0)).toEqual({ x: 0, z: 0 });
    expect(toWorld(1, 0)).toEqual({ x: CELL, z: 0 });
    expect(toWorld(0, 1)).toEqual({ x: 0, z: CELL });
    expect(toWorld(-1, -1).x).toBeCloseTo(-CELL - 6 - 10 - 24);
  });

  it("leaves a street between neighbouring plots", () => {
    const between = toWorld(1, 0).x - toWorld(0, 0).x - HALF * 2;
    expect(between).toBeCloseTo(STREET);
    // The plot next door isn't found from the street between them.
    const mid = (toWorld(0, 0).x + toWorld(1, 0).x) / 2;
    expect(
      landOf([
        { gridX: 0, gridY: 0 },
        { gridX: 1, gridY: 0 },
      ]).at(mid, 0),
    ).toBeNull();
  });

  it("leaves a wider road between local areas", () => {
    const inside = toWorld(3, 0).x - toWorld(2, 0).x;
    const across = toWorld(4, 0).x - toWorld(3, 0).x;
    expect(inside).toBeCloseTo(CELL);
    expect(across).toBeGreaterThan(CELL + 1);
  });

  it("finds the plot under any point, and none on a road", () => {
    const plots = [];
    for (let gy = -9; gy <= 9; gy++)
      for (let gx = -9; gx <= 9; gx++) plots.push({ gridX: gx, gridY: gy });
    const land = landOf(plots);
    for (const plot of plots) {
      const { x, z } = toWorld(plot.gridX, plot.gridY);
      for (const [ox, oz] of [
        [0, 0],
        [0.6, 0.3],
        [-0.5, -0.7],
        [HALF * 0.95, HALF * 0.95],
      ] as const) {
        expect(land.at(x + ox, z + oz)).toBe(plot);
      }
    }
    const road = (toWorld(3, 0).x + toWorld(4, 0).x) / 2;
    expect(land.at(road, 0)).toBeNull();
  });

  it("knows the inside of a square", () => {
    expect(onLot(0, 0, 0, 0)).toBe(true);
    expect(onLot(HALF * 0.95, -HALF * 0.95, 0, 0)).toBe(true);
    expect(onLot(HALF * 1.05, 0, 0, 0)).toBe(false);
    expect(onLot(0, HALF * 0.95, 0, 0, 0.2)).toBe(false);
  });
});

describe("merged plots", () => {
  const plots = [
    { gridX: 0, gridY: 0, owner: "A" },
    { gridX: 1, gridY: 0, owner: "A" },
    { gridX: 0, gridY: 1, owner: "A" },
    { gridX: 1, gridY: 1, owner: "A" },
    { gridX: 2, gridY: 0, owner: "B" },
    { gridX: 3, gridY: 0, owner: null },
    { gridX: 2, gridY: 1, owner: null },
    // Same owner as its neighbour, but across the avenue into the next local area.
    { gridX: 4, gridY: 0, owner: "B" },
    { gridX: 5, gridY: 0, owner: "B" },
  ];
  const land = landOf(plots);

  it("joins one owner's neighbouring plots into one block, filling the street", () => {
    expect(land.links.filter((l) => l.kind === "h")).toHaveLength(3); // A×2, B 4–5
    expect(land.links.filter((l) => l.kind === "v")).toHaveLength(2);
    expect(land.links.filter((l) => l.kind === "c")).toHaveLength(1);
    expect(new Set([0, 1, 2, 3].map((i) => land.estate[i]))).toHaveProperty("size", 1);
    // The street between A's plots is now their ground; the middle of the square too.
    const mid = (toWorld(0, 0).x + toWorld(1, 0).x) / 2;
    expect(land.at(mid, 0)).not.toBeNull();
    expect(land.at(mid, (toWorld(0, 0).z + toWorld(0, 1).z) / 2)).not.toBeNull();
  });

  it("never merges free plots, other owners, or across an avenue", () => {
    expect(land.joined(plots[1]!, plots[4]!)).toBe(false); // A next to B
    expect(land.joined(plots[5]!, plots[6]!)).toBe(false); // free plots
    expect(land.joined(plots[4]!, plots[7]!)).toBe(false); // B, across the avenue
    expect(land.joined(plots[7]!, plots[8]!)).toBe(true);
    const street = (toWorld(2, 0).x + toWorld(3, 0).x) / 2;
    expect(land.at(street, 0)).toBeNull();
  });
});

describe("places", () => {
  it("names every level, the same way each time", () => {
    const a = placesOf(5, -3);
    expect(a).toEqual(placesOf(5, -3));
    expect(a.city.name).toMatch(/ City$/);
    expect(a.district.name).toMatch(/ District$/);
    // Plots in the same 4×4 block share a local area; the next block doesn't.
    expect(placesOf(4, 0).local.id).toBe(placesOf(7, 3).local.id);
    expect(placesOf(8, 0).local.id).not.toBe(placesOf(7, 0).local.id);
  });

  it("counts plots per region", () => {
    const plots = [];
    for (let gy = 0; gy < 8; gy++)
      for (let gx = 0; gx < 8; gx++) plots.push({ gridX: gx, gridY: gy });
    const regions = regionsOf(plots, 1);
    expect(regions.filter((r) => r.level === "local")).toHaveLength(4);
    expect(regions.filter((r) => r.level === "city")).toHaveLength(1);
    expect(regions.find((r) => r.level === "city")?.plots).toBe(64);
  });
});

describe("inside a plot", () => {
  it("puts 16 subplots that don't overlap, each findable from its centre", async () => {
    const { subplotAt, subplotCentre, SUB_COUNT } = await import("./interior");
    for (let i = 0; i < SUB_COUNT; i++) {
      const c = subplotCentre(i);
      expect(subplotAt(c.x, c.z)).toBe(i);
      expect(subplotAt(c.x + 1, c.z - 1)).toBe(i);
    }
  });
});

describe("walking by road", () => {
  it("goes round other plots, never across them", async () => {
    const { navOf, routeTo } = await import("./streets");
    const { boundsOf } = await import("./layout");
    const plots = [];
    for (let gy = 0; gy < 16; gy++)
      for (let gx = 0; gx < 16; gx++) plots.push({ gridX: gx, gridY: gy });
    const nav = navOf(landOf(plots), boundsOf(plots as never));
    const from = toWorld(1, 1);
    const to = toWorld(14, 13);
    const route = routeTo(nav, from, to);
    expect(route.at(-1)).toEqual(to);
    expect(route.length).toBeGreaterThan(1);
    // Sample the whole walk: it only ever stands on the start or the destination plot.
    const index = landOf(plots);
    let at = from;
    for (const next of route) {
      for (let t = 0; t <= 1; t += 0.02) {
        const p = { x: at.x + (next.x - at.x) * t, z: at.z + (next.z - at.z) * t };
        const plot = index.at(p.x, p.z);
        if (plot) expect([`1,1`, `14,13`]).toContain(`${plot.gridX},${plot.gridY}`);
      }
      at = next;
    }
  });
});

describe("place names", () => {
  it("never repeats a city or district name among neighbours", async () => {
    const { placesOf } = await import("./regions");
    const cities = new Set<string>();
    const districts = new Set<string>();
    for (let cy = -2; cy < 2; cy++)
      for (let cx = -2; cx < 2; cx++) cities.add(placesOf(cx * 8, cy * 8).city.name);
    for (let dy = -1; dy < 1; dy++)
      for (let dx = -1; dx < 1; dx++) districts.add(placesOf(dx * 16, dy * 16).district.name);
    expect(cities.size).toBe(16);
    expect(districts.size).toBe(4);
  });
});
