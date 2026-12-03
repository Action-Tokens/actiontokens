import {
  SUB_CELLS,
  SUB_COLUMNS,
  SUB_PITCH,
  SUB_TOP_Y,
  subGridOrigin,
  subplotColRow,
} from "./interior";
import { type Land, type LandPlot, LOT_TOP_Y, toWorld } from "./layout";

/**
 * The build sandbox, Fortnite-style. Building happens on a grid of 2.4 m cells, up to 4 levels
 * high. A plot is 3×3 cells and the street between two plots is 3 cells, so plots 6 cells apart
 * line up on one grid: an owner whose neighbouring plots merge into a block builds on all of it,
 * the ground between the plots included (it's their land too). Pieces snap to the grid: walls,
 * doors and windows stand on a cell's edge; floors, stairs, roofs and props fill a cell.
 *
 * Each piece is stored with the plot it's nearest to, in that plot's cells (so a piece on the
 * ground between two plots has a cell just outside one of them: −3…5). Building works on the
 * whole block in grid cells shared by its plots ("global" cells).
 */

export const PIECE_TYPES = [
  "wall",
  "door",
  "window",
  "floor",
  "stairs",
  "roof",
  "crate",
  "tree",
  "lamp",
  "plant",
] as const;
export type PieceType = (typeof PIECE_TYPES)[number];

/** A stored piece: its type, cell on its plot (i across, j down), level, direction (0 N, 1 E, 2 S, 3 W), material. */
export type Piece = { t: PieceType; i: number; j: number; l: number; r: number; m: number };
/** A piece in the block's shared grid. */
export type Placed = Omit<Piece, "i" | "j"> & { gi: number; gj: number };

/** Cells across a plot, and from one plot to the next (plot + street). */
export const PLOT_CELLS = 3;
export const PITCH = 6;
export const LEVELS = 4;
export const MAX_PIECES = 150;
export const CELL_B = 2.4;
export const LEVEL_H = 3.4;
export const FLOOR_T = 0.2;
export const WALL_T = 0.22;
/** A door's opening (width, height) and a roof's height above the walls. */
export const DOOR_W = 1.2;
export const DOOR_H = 2.9;
export const ROOF_H = 1.8;
const STEP_UP = 0.65;
/** The character is about 2.7 m tall (drawn at 1.5× life size). */
const BODY = 2.5;
const RADIUS = 0.3;

export const MATERIALS = [
  { name: "Wood", colour: "#c98b4f" },
  { name: "Brick", colour: "#c4583e" },
  { name: "Metal", colour: "#93a8ba" },
] as const;

/** North, east, south, west as steps on the grid. */
export const DIRS = [
  { x: 0, z: -1 },
  { x: 1, z: 0 },
  { x: 0, z: 1 },
  { x: -1, z: 0 },
] as const;

type Spot = { gridX: number; gridY: number };

/** The height a level starts at, above the ground the build stands on (a plot's top by default). */
export const levelY = (l: number, base = LOT_TOP_Y) => base + l * LEVEL_H;

/** A plot's north-west corner, where its cell (0, 0) starts. */
export function cornerOf(plot: Spot) {
  const c = toWorld(plot.gridX, plot.gridY);
  return { x: c.x - (PLOT_CELLS * CELL_B) / 2, z: c.z - (PLOT_CELLS * CELL_B) / 2 };
}

/**
 * A build area: one plot, or a block of merged plots and the ground between them. `on` says
 * whether a shared-grid cell is part of it; `home` which plot a cell's pieces are kept with.
 */
export type Area = {
  plots: (LandPlot & { number: number })[];
  /** The height of the ground it's built on (a plot's top, or a subplot's). */
  baseY: number;
  /** Inside a plot: the subplots (by index) that make up the block. */
  members?: number[];
  /** World position of a shared-grid cell's north-west corner. */
  corner: (gi: number, gj: number) => { x: number; z: number };
  /** The shared-grid cell under a world position. */
  cellAt: (x: number, z: number) => { gi: number; gj: number };
  on: (gi: number, gj: number) => boolean;
  home: (gi: number, gj: number) => number;
};

/** The build area of the block a plot is part of. */
export function areaOf<P extends LandPlot & { number: number }>(land: Land<P>, plot: P): Area {
  const estate = land.estate[land.indexOf(plot)]!;
  const plots = land.plots.filter((_, i) => land.estate[i] === estate);
  const ref = cornerOf(plot);
  const corner = (gi: number, gj: number) => ({
    x: ref.x + (gi - plot.gridX * PITCH) * CELL_B,
    z: ref.z + (gj - plot.gridY * PITCH) * CELL_B,
  });
  const cellAt = (x: number, z: number) => ({
    gi: Math.floor((x - ref.x) / CELL_B) + plot.gridX * PITCH,
    gj: Math.floor((z - ref.z) / CELL_B) + plot.gridY * PITCH,
  });
  const on = (gi: number, gj: number) => {
    const c = corner(gi, gj);
    const under = land.at(c.x + CELL_B / 2, c.z + CELL_B / 2);
    return !!under && land.estate[land.indexOf(under)] === estate;
  };
  // The plot whose middle is nearest (ties to the lower number), so every cell has one home.
  const home = (gi: number, gj: number) => {
    let best = plots[0]!;
    let bestD = Infinity;
    for (const p of plots) {
      const d = Math.hypot(gi + 0.5 - (p.gridX * PITCH + 1.5), gj + 0.5 - (p.gridY * PITCH + 1.5));
      if (d < bestD - 1e-9 || (Math.abs(d - bestD) < 1e-9 && p.number < best.number))
        [best, bestD] = [p, d];
    }
    return best.number;
  };
  return { plots, baseY: LOT_TOP_Y, corner, cellAt, on, home };
}

/** A stored piece in the block's shared grid, and back. */
export const placedOf = (plot: Spot, p: Piece): Placed => {
  const { i, j, ...rest } = p;
  return { ...rest, gi: plot.gridX * PITCH + i, gj: plot.gridY * PITCH + j };
};
export const pieceOf = (plot: Spot, g: Placed): Piece => {
  const { gi, gj, ...rest } = g;
  return { ...rest, i: gi - plot.gridX * PITCH, j: gj - plot.gridY * PITCH };
};

/** Everything built on a block, in its shared grid, from what's kept with each of its plots. */
export function areaPieces(area: Area, builds: Record<number, Piece[]>): Placed[] {
  return area.plots.flatMap((plot) =>
    (builds[plot.number] ?? []).map((p) => placedOf(plot, p)).filter((g) => area.on(g.gi, g.gj)),
  );
}

/** A block's pieces split back to the plots they're kept with (each plot's list, possibly empty). */
export function splitPieces(area: Area, pieces: Placed[]): Record<number, Piece[]> {
  const out: Record<number, Piece[]> = Object.fromEntries(area.plots.map((p) => [p.number, []]));
  const byNumber = new Map(area.plots.map((p) => [p.number, p]));
  for (const g of pieces) {
    const number = area.home(g.gi, g.gj);
    out[number]!.push(pieceOf(byNumber.get(number)!, g));
  }
  return out;
}

const cellKey = (g: Pick<Placed, "gi" | "gj">, l: number) => `${g.gi},${g.gj},${l}`;

/**
 * The places a piece takes, so two pieces never fill the same one: a wall, door or window takes
 * its edge (one name whichever side it's seen from); a floor its cell's floor; a roof the space
 * on top of its level's walls (where the next level's floor would be); anything else the space in
 * its cell at its level (stairs also take the floor).
 */
export function slotsOf(g: Placed): string[] {
  if (g.t === "wall" || g.t === "door" || g.t === "window") {
    let { gi, gj, r } = g;
    if (r === 1) [gi, r] = [gi + 1, 3];
    else if (r === 2) [gj, r] = [gj + 1, 0];
    return [`w:${gi},${gj},${r},${g.l}`];
  }
  if (g.t === "floor") return [`f:${cellKey(g, g.l)}`];
  if (g.t === "stairs") return [`f:${cellKey(g, g.l)}`, `x:${cellKey(g, g.l)}`];
  if (g.t === "roof") return [`r:${cellKey(g, g.l)}`, `f:${cellKey(g, g.l + 1)}`];
  return [`x:${cellKey(g, g.l)}`];
}

/** Whether a piece may go in: on the block, room for it, and not over the limit. */
export function canPlace(area: Area, pieces: Placed[], g: Placed) {
  if (g.l < 0 || g.l >= LEVELS || !area.on(g.gi, g.gj)) return false;
  if (pieces.length >= MAX_PIECES * Math.max(1, area.plots.length, area.members?.length ?? 0))
    return false;
  const taken = new Set(pieces.flatMap(slotsOf));
  return slotsOf(g).every((slot) => !taken.has(slot));
}

/** Everything in a cell at a level (walls placed from it included): what the delete tool clears. */
const inCell = (g: Placed, at: Pick<Placed, "gi" | "gj" | "l">) =>
  g.gi === at.gi && g.gj === at.gj && g.l === at.l;
export const cellUsed = (pieces: Placed[], at: Pick<Placed, "gi" | "gj" | "l">) =>
  pieces.some((g) => inCell(g, at));
export const clearCell = (pieces: Placed[], at: Pick<Placed, "gi" | "gj" | "l">) =>
  pieces.filter((g) => !inCell(g, at));

/** A solid part of a piece, in world metres. Stairs' tops slope up towards `ramp` (a direction). */
export type Box = {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  /** Can be stood on (floors, stairs, crates, a roof's flat top… ); walls, trees and lamps can't. */
  walkable: boolean;
  ramp?: number;
};

/**
 * The solid parts of one piece whose cell starts at world corner (x0, z0). `onFloor` says whether
 * its cell has a floor at its level, for props to stand on.
 */
export function boxesOf(
  g: Placed,
  x0: number,
  z0: number,
  onFloor: boolean,
  base = LOT_TOP_Y,
): Box[] {
  const y0 = levelY(g.l, base);
  const cell = { minX: x0, maxX: x0 + CELL_B, minZ: z0, maxZ: z0 + CELL_B };
  const cx = x0 + CELL_B / 2;
  const cz = z0 + CELL_B / 2;
  const propY = y0 + (onFloor ? FLOOR_T : 0);
  const centred = (w: number, y: number, h: number, walkable: boolean): Box => ({
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minZ: cz - w / 2,
    maxZ: cz + w / 2,
    minY: y,
    maxY: y + h,
    walkable,
  });
  switch (g.t) {
    case "floor":
      return [{ ...cell, minY: y0, maxY: y0 + FLOOR_T, walkable: true }];
    case "wall":
    case "window":
    case "door": {
      const d = DIRS[g.r]!;
      const t = WALL_T / 2;
      const along = d.x === 0; // the wall runs east–west
      const edgeX = d.x > 0 ? cell.maxX : cell.minX;
      const edgeZ = d.z > 0 ? cell.maxZ : cell.minZ;
      // A part of the wall from a to b along it (metres from its start), and from y to y + h.
      const part = (a: number, b: number, y: number, h: number): Box =>
        along
          ? {
              minX: x0 + a,
              maxX: x0 + b,
              minZ: edgeZ - t,
              maxZ: edgeZ + t,
              minY: y,
              maxY: y + h,
              walkable: false,
            }
          : {
              minX: edgeX - t,
              maxX: edgeX + t,
              minZ: z0 + a,
              maxZ: z0 + b,
              minY: y,
              maxY: y + h,
              walkable: false,
            };
      if (g.t !== "door") return [part(0, CELL_B, y0, LEVEL_H)];
      // A door: the two sides and the lintel; the opening is walked through.
      const side = (CELL_B - DOOR_W) / 2;
      return [
        part(0, side, y0, LEVEL_H),
        part(CELL_B - side, CELL_B, y0, LEVEL_H),
        part(side, CELL_B - side, y0 + DOOR_H, LEVEL_H - DOOR_H),
      ];
    }
    case "stairs":
      return [{ ...cell, minY: y0, maxY: y0 + LEVEL_H + FLOOR_T, walkable: true, ramp: g.r }];
    case "roof":
      return [{ ...cell, minY: y0 + LEVEL_H, maxY: y0 + LEVEL_H + ROOF_H, walkable: false }];
    case "crate":
      return [centred(1.5, propY, 1.5, true)];
    case "tree":
      return [centred(0.6, propY, 5.4, false)];
    case "lamp":
      return [centred(0.3, propY, 4.3, false)];
    case "plant":
      return [];
  }
}

/** How high a stairway's top is at (x, z): low on the side away from its direction. */
function rampTop(b: Box, x: number, z: number) {
  const d = DIRS[b.ramp!]!;
  const t =
    d.x > 0
      ? (x - b.minX) / (b.maxX - b.minX)
      : d.x < 0
        ? (b.maxX - x) / (b.maxX - b.minX)
        : d.z > 0
          ? (z - b.minZ) / (b.maxZ - b.minZ)
          : (b.maxZ - z) / (b.maxZ - b.minZ);
  return b.minY + Math.min(1, Math.max(0, t)) * (b.maxY - b.minY);
}

/** The solid parts of everything kept with one plot (in its own cells), for the terrain. */
export function plotBoxes(plot: Spot, pieces: Piece[], keep: (p: Piece) => boolean = () => true) {
  const c = cornerOf(plot);
  const kept = pieces.filter(keep);
  const floors = new Set(kept.filter((p) => p.t === "floor").map((p) => `${p.i},${p.j},${p.l}`));
  return kept.flatMap((p) =>
    boxesOf(
      placedOf(plot, p),
      c.x + p.i * CELL_B,
      c.z + p.j * CELL_B,
      floors.has(`${p.i},${p.j},${p.l}`),
    ),
  );
}

/**
 * The highest built surface under (x, z) the player can step onto from height `y` (a little
 * higher counts: steps and stairs), or null when there is none; floors overhead don't count.
 */
export function surfaceAt(boxes: Box[], x: number, z: number, y: number): number | null {
  let best: number | null = null;
  for (const b of boxes) {
    if (!b.walkable || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
    const top = b.ramp === undefined ? b.maxY : rampTop(b, x, z);
    if (top <= y + STEP_UP && (best === null || top > best)) best = top;
  }
  return best;
}

/** Whether something built stops a player at (x, z) whose feet are at `y`. */
export function blockedAt(boxes: Box[], x: number, z: number, y: number) {
  for (const b of boxes) {
    if (b.ramp !== undefined) continue; // stairs are walked up, not into
    if (x < b.minX - RADIUS || x > b.maxX + RADIUS || z < b.minZ - RADIUS || z > b.maxZ + RADIUS)
      continue;
    if (b.maxY > y + STEP_UP && b.minY < y + BODY) return true;
  }
  return false;
}

/** The level the player's feet are on. */
export const levelOf = (y: number, base = LOT_TOP_Y) =>
  Math.min(LEVELS - 1, Math.max(0, Math.floor((y - base + 0.4) / LEVEL_H)));

/**
 * Where the piece in hand would go, Fortnite-style: a wall (door, window) on the edge of the
 * cell the player stands in, facing where they look; anything else in the cell just ahead. The
 * level is the one their feet are on, plus `up` (−1…+1, to build a floor or roof above them).
 * `turn` adds quarter turns. Null when they aren't on (or right beside) the area.
 */
export function targetFor(
  area: Area,
  player: { x: number; z: number; y: number },
  yaw: number,
  tool: PieceType,
  turn: number,
  material: number,
  up: number,
): Placed | null {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const facing = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 3) : fz > 0 ? 2 : 0;
  const here = area.cellAt(player.x, player.z);
  const ahead = area.cellAt(player.x + fx * 1.8, player.z + fz * 1.8);
  const l = Math.min(LEVELS - 1, Math.max(0, levelOf(player.y, area.baseY) + up));
  const base = { l, m: material };
  if (tool === "wall" || tool === "door" || tool === "window") {
    // From just off the area, aim at the edge of the cell ahead instead.
    const cell = area.on(here.gi, here.gj) ? here : ahead;
    if (!area.on(cell.gi, cell.gj)) return null;
    const r = cell === here ? facing : (facing + 2) % 4;
    return { t: tool, ...cell, r, ...base };
  }
  const cell = area.on(ahead.gi, ahead.gj) ? ahead : here;
  if (!area.on(cell.gi, cell.gj)) return null;
  const r = (facing + turn) % 4;
  return { t: tool, ...cell, r, ...base };
}

/* ── Subplots: the same rules inside a plot ─────────────────────────────────────────────────── */

/**
 * The subplots grouped into blocks, as plots are outside: side-by-side subplots with the same
 * holder (`holders[index]`: the owner for the subplots they keep, a tenant for theirs) merge,
 * the path between them included. Diagonal neighbours don't.
 */
export function subplotBlocks(holders: string[]): number[][] {
  const parent = holders.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  holders.forEach((h, i) => {
    const { col, row } = subplotColRow(i);
    if (col < SUB_COLUMNS - 1 && holders[i + 1] === h) parent[find(i)] = find(i + 1);
    if (row < SUB_COLUMNS - 1 && holders[i + SUB_COLUMNS] === h)
      parent[find(i)] = find(i + SUB_COLUMNS);
  });
  const blocks = new Map<number, number[]>();
  holders.forEach((_, i) => {
    const r = find(i);
    blocks.set(r, [...(blocks.get(r) ?? []), i]);
  });
  return [...blocks.values()];
}

/** The block a subplot is in. */
export const blockOf = (blocks: number[][], index: number) =>
  blocks.find((b) => b.includes(index)) ?? [index];

/**
 * The build area of a block of subplots: their cells and the path cells between them (and the
 * square in the middle of four), on the subplots' shared grid, standing on their tops. Each
 * cell's pieces are kept with the nearest subplot of the block.
 */
export function subplotBlockArea(members: number[], baseY = SUB_TOP_Y): Area {
  const o = subGridOrigin();
  const set = new Set(members);
  const member = (col: number, row: number) =>
    col >= 0 &&
    row >= 0 &&
    col < SUB_COLUMNS &&
    row < SUB_COLUMNS &&
    set.has(row * SUB_COLUMNS + col);
  const on = (gi: number, gj: number) => {
    const col = Math.floor(gi / SUB_PITCH);
    const row = Math.floor(gj / SUB_PITCH);
    const inX = gi - col * SUB_PITCH < SUB_CELLS;
    const inZ = gj - row * SUB_PITCH < SUB_CELLS;
    if (inX && inZ) return member(col, row);
    if (!inX && inZ) return member(col, row) && member(col + 1, row);
    if (inX && !inZ) return member(col, row) && member(col, row + 1);
    return (
      member(col, row) && member(col + 1, row) && member(col, row + 1) && member(col + 1, row + 1)
    );
  };
  const sorted = [...members].sort((a, b) => a - b);
  const home = (gi: number, gj: number) => {
    let best = sorted[0]!;
    let bestD = Infinity;
    for (const m of sorted) {
      const { col, row } = subplotColRow(m);
      const d = Math.hypot(gi + 0.5 - (col * SUB_PITCH + 2), gj + 0.5 - (row * SUB_PITCH + 2));
      if (d < bestD - 1e-9) [best, bestD] = [m, d];
    }
    return best;
  };
  return {
    plots: [],
    members,
    baseY,
    corner: (gi, gj) => ({ x: o.x + gi * CELL_B, z: o.z + gj * CELL_B }),
    cellAt: (x, z) => ({
      gi: Math.floor((x - o.x) / CELL_B),
      gj: Math.floor((z - o.z) / CELL_B),
    }),
    on,
    home,
  };
}

/** A subplot's stored piece (cells from its own corner) on the shared grid, and back. */
export const subPlaced = (index: number, p: Piece): Placed => {
  const { col, row } = subplotColRow(index);
  const { i, j, ...rest } = p;
  return { ...rest, gi: col * SUB_PITCH + i, gj: row * SUB_PITCH + j };
};
export const subPiece = (index: number, g: Placed): Piece => {
  const { col, row } = subplotColRow(index);
  const { gi, gj, ...rest } = g;
  return { ...rest, i: gi - col * SUB_PITCH, j: gj - row * SUB_PITCH };
};

/** Everything built on a block of subplots, on the shared grid. */
export function blockPieces(area: Area, subBuilds: Record<number, Piece[]>): Placed[] {
  return (area.members ?? []).flatMap((m) =>
    (subBuilds[m] ?? []).map((p) => subPlaced(m, p)).filter((g) => area.on(g.gi, g.gj)),
  );
}

/** A block's pieces split back to the subplots they're kept with (each member's list). */
export function splitBlock(area: Area, pieces: Placed[]): Record<number, Piece[]> {
  const out: Record<number, Piece[]> = Object.fromEntries((area.members ?? []).map((m) => [m, []]));
  for (const g of pieces) {
    const m = area.home(g.gi, g.gj);
    out[m]!.push(subPiece(m, g));
  }
  return out;
}

/** The solid parts of everything built on a block of subplots. */
export function blockBoxes(area: Area, subBuilds: Record<number, Piece[]>) {
  const pieces = blockPieces(area, subBuilds);
  const floors = new Set(
    pieces.filter((g) => g.t === "floor").map((g) => `${g.gi},${g.gj},${g.l}`),
  );
  return pieces.flatMap((g) => {
    const c = area.corner(g.gi, g.gj);
    return boxesOf(g, c.x, c.z, floors.has(`${g.gi},${g.gj},${g.l}`), area.baseY);
  });
}
