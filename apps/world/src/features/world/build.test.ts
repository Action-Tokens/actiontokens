import { describe, expect, it } from "vitest";

import {
  areaOf,
  areaPieces,
  blockedAt,
  canPlace,
  CELL_B,
  cellUsed,
  clearCell,
  FLOOR_T,
  LEVEL_H,
  levelY,
  PITCH,
  type Placed,
  plotBoxes,
  splitPieces,
  surfaceAt,
  targetFor,
} from "./build";
import { landOf, STREET, toWorld } from "./layout";

// One owner's 2×2 block (plots 1–4), a neighbour's plot east of it, and a lone corner plot.
const plots = [
  { number: 1, gridX: 0, gridY: 0, owner: "A" },
  { number: 2, gridX: 1, gridY: 0, owner: "A" },
  { number: 3, gridX: 0, gridY: 1, owner: "A" },
  { number: 4, gridX: 1, gridY: 1, owner: "A" },
  { number: 5, gridX: 2, gridY: 0, owner: "B" },
  { number: 6, gridX: 2, gridY: 2, owner: "A" }, // only touches plot 4 at a corner
];
const land = landOf(plots);
const block = areaOf(land, plots[0]!);
const lone = areaOf(land, plots[4]!);
const piece = (over: Partial<Placed>): Placed => ({
  t: "floor",
  gi: 1,
  gj: 1,
  l: 0,
  r: 0,
  m: 0,
  ...over,
});
const centre = (gi: number, gj: number) => {
  const c = block.corner(gi, gj);
  return { x: c.x + CELL_B / 2, z: c.z + CELL_B / 2 };
};

describe("the build grid", () => {
  it("lines plots and the street between them up on one grid", () => {
    expect(STREET).toBeCloseTo(3 * CELL_B);
    expect(toWorld(1, 0).x - toWorld(0, 0).x).toBeCloseTo(PITCH * CELL_B);
  });

  it("covers one owner's whole block, the ground between its plots too", () => {
    expect(block.plots.map((p) => p.number)).toEqual([1, 2, 3, 4]);
    // Inside plot 1, on the street between plots 1 and 2, and the middle of the four.
    expect(block.on(1, 1)).toBe(true);
    expect(block.on(4, 1)).toBe(true);
    expect(block.on(4, 4)).toBe(true);
    // Not the street to the neighbour's plot, nor the diagonal plot.
    expect(block.on(10, 1)).toBe(false);
    expect(block.on(13, 13)).toBe(false);
    expect(areaOf(land, plots[5]!).plots).toHaveLength(1);
  });

  it("keeps each piece with its nearest plot, and puts them back together", () => {
    const pieces = [piece({ gi: 1, gj: 1 }), piece({ gi: 5, gj: 1 }), piece({ gi: 7, gj: 7 })];
    const split = splitPieces(block, pieces);
    expect(split[1]).toEqual([{ t: "floor", i: 1, j: 1, l: 0, r: 0, m: 0 }]);
    // The street cell nearer plot 2 is kept with plot 2, just west of it.
    expect(split[2]).toEqual([{ t: "floor", i: -1, j: 1, l: 0, r: 0, m: 0 }]);
    expect(split[4]).toHaveLength(1);
    expect(areaPieces(block, split)).toHaveLength(3);
  });
});

describe("placing pieces", () => {
  it("never puts two pieces in one place, or off the block", () => {
    const floor = piece({});
    expect(canPlace(block, [], floor)).toBe(true);
    expect(canPlace(block, [floor], floor)).toBe(false);
    expect(canPlace(block, [floor], piece({ t: "crate" }))).toBe(true);
    expect(canPlace(block, [floor], piece({ t: "stairs" }))).toBe(false);
    expect(canPlace(block, [], piece({ gi: 10 }))).toBe(false);
    expect(canPlace(lone, [], piece({ gi: 13, gj: 1 }))).toBe(true);
    expect(canPlace(block, [], piece({ l: 4 }))).toBe(false);
  });

  it("knows a shared edge is one place, and a roof takes the floor above", () => {
    const east = piece({ t: "wall", gi: 0, gj: 0, r: 1 });
    expect(canPlace(block, [east], piece({ t: "door", gi: 1, gj: 0, r: 3 }))).toBe(false);
    const roof = piece({ t: "roof" });
    expect(canPlace(block, [roof], piece({ l: 1 }))).toBe(false);
  });

  it("clears everything in the aimed cell", () => {
    const pieces = [piece({}), piece({ t: "crate" }), piece({ t: "floor", l: 1 })];
    expect(cellUsed(pieces, { gi: 1, gj: 1, l: 0 })).toBe(true);
    expect(clearCell(pieces, { gi: 1, gj: 1, l: 0 })).toEqual([piece({ t: "floor", l: 1 })]);
  });
});

describe("standing and bumping", () => {
  const split = splitPieces(block, [
    piece({}),
    piece({ l: 1 }),
    piece({ t: "wall", gi: 0, gj: 0, r: 0 }),
    piece({ t: "door", gi: 2, gj: 2, r: 2 }),
    piece({ t: "stairs", gi: 4, gj: 1, r: 1 }),
  ]);
  const boxes = block.plots.flatMap((p) => plotBoxes(p, split[p.number] ?? []));

  it("stands on the floor underfoot, not the one overhead", () => {
    const { x, z } = centre(1, 1);
    expect(surfaceAt(boxes, x, z, levelY(0))).toBeCloseTo(levelY(0) + FLOOR_T);
    expect(surfaceAt(boxes, x, z, levelY(1))).toBeCloseTo(levelY(1) + FLOOR_T);
  });

  it("walks up stairs on the ground between plots", () => {
    const c = block.corner(4, 1);
    const z = c.z + CELL_B / 2;
    expect(surfaceAt(boxes, c.x + 0.1, z, levelY(0))!).toBeLessThan(levelY(0) + 0.3);
    expect(surfaceAt(boxes, c.x + CELL_B - 0.1, z, levelY(0) + LEVEL_H)!).toBeGreaterThan(
      levelY(1),
    );
  });

  it("is stopped by a wall, walks through a doorway, and under an upper floor", () => {
    expect(blockedAt(boxes, centre(0, 0).x, block.corner(0, 0).z, levelY(0))).toBe(true);
    const door = block.corner(2, 3);
    expect(blockedAt(boxes, door.x + CELL_B / 2, door.z, levelY(0))).toBe(false);
    expect(blockedAt(boxes, door.x + 0.2, door.z, levelY(0))).toBe(true);
    const { x, z } = centre(1, 1);
    expect(blockedAt(boxes, x, z, levelY(0) + FLOOR_T)).toBe(false);
  });
});

describe("aiming", () => {
  it("puts a wall on the edge you face, and a floor in the cell ahead", () => {
    const player = { ...centre(1, 1), y: levelY(0) };
    // yaw 0 looks north (−z).
    expect(targetFor(block, player, 0, "wall", 0, 2, 0)).toMatchObject({
      gi: 1,
      gj: 1,
      r: 0,
      m: 2,
    });
    expect(targetFor(block, player, 0, "floor", 0, 0, 0)).toMatchObject({ gi: 1, gj: 0, l: 0 });
    // A floor a level up, from the ground.
    expect(targetFor(block, player, 0, "floor", 0, 0, 1)).toMatchObject({ l: 1 });
    // Far from the block: nothing.
    expect(targetFor(block, { ...centre(-20, 0), y: 0 }, 0, "floor", 0, 0, 0)).toBeNull();
  });
});

describe("building on subplots", () => {
  it("merges side-by-side subplots with one holder, never diagonal ones", async () => {
    const { subplotBlocks } = await import("./build");
    // Owner keeps all but 5 and 10 (two tenants, touching only at a corner).
    const holders = Array.from({ length: 16 }, (_, i) =>
      i === 5 ? "tenant:a" : i === 10 ? "tenant:b" : "owner",
    );
    const blocks = subplotBlocks(holders);
    expect(blocks).toContainEqual([5]);
    expect(blocks).toContainEqual([10]);
    expect(blocks.find((b) => b.includes(0))).toHaveLength(14);
  });

  it("builds across a block, the path between included, standing on the subplots", async () => {
    const {
      subplotBlockArea,
      blockPieces,
      splitBlock,
      blockBoxes,
      surfaceAt,
      canPlace,
      levelY,
      FLOOR_T,
    } = await import("./build");
    const { SUB_TOP_Y } = await import("./interior");
    // Subplots 1 and 2 (top row, side by side) as one block.
    const area = subplotBlockArea([0, 1]);
    expect(area.baseY).toBeCloseTo(SUB_TOP_Y);
    expect(area.on(0, 0) && area.on(3, 3)).toBe(true);
    expect(area.on(4, 1)).toBe(true); // the path between them
    expect(area.on(5, 0)).toBe(true); // subplot 2
    expect(area.on(4, 4)).toBe(false); // the path below: not between two of the block
    expect(area.on(10, 0)).toBe(false); // subplot 3: not in the block
    const path = { t: "floor" as const, gi: 4, gj: 1, l: 0, r: 0, m: 0 };
    expect(canPlace(area, [], path)).toBe(true);
    // Kept with the nearest subplot (a tie goes to the lower), and put back together.
    const split = splitBlock(area, [path]);
    expect(split[0]).toEqual([{ t: "floor", i: 4, j: 1, l: 0, r: 0, m: 0 }]);
    expect(blockPieces(area, split)).toEqual([path]);
    const c = area.corner(4, 1);
    expect(surfaceAt(blockBoxes(area, split), c.x + 1, c.z + 1, SUB_TOP_Y)).toBeCloseTo(
      levelY(0, SUB_TOP_Y) + FLOOR_T,
    );
  });
});
