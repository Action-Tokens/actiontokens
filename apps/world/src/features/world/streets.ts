import { type Bounds, type Land, type LandPlot, PAVE, PAVE_R, type Plot, toWorld } from "./layout";
import { type Region, regionsOf } from "./regions";
import type { Point } from "./store";

/**
 * The streets. Every plot (or merged block of plots) is its own lot with a street all round it,
 * so the streets make a grid; between local areas, cities and districts the gaps are wider,
 * straight avenues, with a ring road round the whole settlement.
 */

export type Line = { x1: number; z1: number; x2: number; z2: number };

/** Each local area's extent, out to its plots' pavements. */
export const localsOf = (plots: Pick<Plot, "gridX" | "gridY">[]) =>
  regionsOf(plots, PAVE_R).filter((r) => r.level === "local");

/** The middle of every gap between areas along one axis. */
function gaps(edges: { lo: number; hi: number }[]) {
  const sorted = [...edges].sort((a, b) => a.lo - b.lo);
  const mids: number[] = [];
  let reach = -Infinity;
  for (const edge of sorted) {
    if (edge.lo - reach > 1.5 && reach > -Infinity) mids.push((reach + edge.lo) / 2);
    reach = Math.max(reach, edge.hi);
  }
  return [...new Set(mids.map((m) => Math.round(m * 10) / 10))];
}

/** The avenues between areas and the ring road, as straight centre lines. */
export function avenuesOf(locals: Region[], bounds: Bounds): Line[] {
  const minX = bounds.minX - 1;
  const maxX = bounds.maxX + 1;
  const minZ = bounds.minZ - 1;
  const maxZ = bounds.maxZ + 1;
  const xs = [minX, ...gaps(locals.map((r) => ({ lo: r.minX, hi: r.maxX }))), maxX];
  const zs = [minZ, ...gaps(locals.map((r) => ({ lo: r.minZ, hi: r.maxZ }))), maxZ];
  return [
    ...xs.map((x) => ({ x1: x, z1: minZ, x2: x, z2: maxZ })),
    ...zs.map((z) => ({ x1: minX, z1: z, x2: maxX, z2: z })),
  ];
}

/**
 * The centre lines of the streets between neighbouring plots, alongside the plots (crossings are
 * left clear). Merged plots have no street between them; plots facing an avenue use its line.
 */
export function streetLinesOf<P extends LandPlot>(land: Land<P>): Line[] {
  const cell = new Map(land.plots.map((p) => [`${p.gridX},${p.gridY}`, p]));
  const lines: Line[] = [];
  for (const p of land.plots) {
    const c = toWorld(p.gridX, p.gridY);
    const east = cell.get(`${p.gridX + 1},${p.gridY}`);
    const south = cell.get(`${p.gridX},${p.gridY + 1}`);
    if (east && !land.joined(p, east)) {
      const e = toWorld(east.gridX, east.gridY);
      const x = (c.x + e.x) / 2;
      // Only the plots of one local area are this close; across an avenue the gap is wider.
      if (e.x - c.x < PAVE_R * 2 + 8)
        lines.push({ x1: x, z1: c.z - PAVE_R, x2: x, z2: c.z + PAVE_R });
    }
    if (south && !land.joined(p, south)) {
      const d = toWorld(south.gridX, south.gridY);
      const z = (c.z + d.z) / 2;
      if (d.z - c.z < PAVE_R * 2 + 8)
        lines.push({ x1: c.x - PAVE_R, z1: z, x2: c.x + PAVE_R, z2: z });
    }
  }
  return lines;
}

/**
 * Where a walker may go: a grid over the settlement, one cell per RES metres, marking the cells
 * a plot (with its pavement and a little room) covers. Each blocked cell remembers its block, so
 * a route can start on the block underfoot and end on the block it's going to.
 */
export type Nav = {
  minX: number;
  minZ: number;
  w: number;
  h: number;
  /** -1 where it's street, else the estate (block of plots) covering the cell. */
  owner: Int32Array;
};

const RES = 1;

export function navOf<P extends LandPlot>(land: Land<P>, bounds: Bounds): Nav {
  const minX = bounds.minX - 6;
  const minZ = bounds.minZ - 6;
  const w = Math.ceil((bounds.maxX + 6 - minX) / RES);
  const h = Math.ceil((bounds.maxZ + 6 - minZ) / RES);
  const owner = new Int32Array(w * h).fill(-1);
  // Keep a walker clear of the kerbs: the plot, its pavement and half a metre more. A cell
  // remembers the block (estate) it's in, so a route may cross the whole block it starts on.
  const clear = -(PAVE + 0.5);
  for (let gz = 0; gz < h; gz++)
    for (let gx = 0; gx < w; gx++) {
      const plot = land.at(minX + (gx + 0.5) * RES, minZ + (gz + 0.5) * RES, clear);
      if (plot) owner[gz * w + gx] = land.estate[land.indexOf(plot)]!;
    }
  return { minX, minZ, w, h, owner };
}

/** A small binary heap of cell indices ordered by score. */
class Heap {
  private items: number[] = [];
  constructor(private score: Float64Array) {}
  get size() {
    return this.items.length;
  }
  push(i: number) {
    const a = this.items;
    a.push(i);
    let n = a.length - 1;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (this.score[a[p]!]! <= this.score[a[n]!]!) break;
      [a[p], a[n]] = [a[n]!, a[p]!];
      n = p;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let n = 0;
      for (;;) {
        const l = n * 2 + 1;
        const r = l + 1;
        let m = n;
        if (l < a.length && this.score[a[l]!]! < this.score[a[m]!]!) m = l;
        if (r < a.length && this.score[a[r]!]! < this.score[a[m]!]!) m = r;
        if (m === n) break;
        [a[m], a[n]] = [a[n]!, a[m]!];
        n = m;
      }
    }
    return top;
  }
}

/**
 * The shortest way from one point to another by street (A* over the walk grid, then pulled
 * straight wherever the way is clear), as waypoints ending exactly at `to`. The plots the route
 * starts and ends on are open; every other plot is walked round.
 */
export function routeTo(nav: Nav, from: Point, to: Point): Point[] {
  const { w, h, owner, minX, minZ } = nav;
  const cellOf = (p: Point) => {
    const gx = Math.min(w - 1, Math.max(0, Math.floor((p.x - minX) / RES)));
    const gz = Math.min(h - 1, Math.max(0, Math.floor((p.z - minZ) / RES)));
    return gz * w + gx;
  };
  const start = cellOf(from);
  const goal = cellOf(to);
  const open = new Set([owner[start], owner[goal]].filter((o) => o !== -1));
  const free = (i: number) => owner[i] === -1 || open.has(owner[i]!);

  const gScore = new Float64Array(w * h).fill(Infinity);
  const fScore = new Float64Array(w * h).fill(Infinity);
  const came = new Int32Array(w * h).fill(-1);
  const gx = goal % w;
  const gz = Math.floor(goal / w);
  const guess = (i: number) => {
    const dx = Math.abs((i % w) - gx);
    const dz = Math.abs(Math.floor(i / w) - gz);
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
  };
  gScore[start] = 0;
  fScore[start] = guess(start);
  const heap = new Heap(fScore);
  heap.push(start);
  const closed = new Uint8Array(w * h);
  let found = false;
  while (heap.size) {
    const i = heap.pop();
    if (i === goal) {
      found = true;
      break;
    }
    if (closed[i]) continue;
    closed[i] = 1;
    const x = i % w;
    const z = Math.floor(i / w);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const n = nz * w + nx;
        if (closed[n] || !free(n)) continue;
        // No squeezing diagonally between two blocked cells.
        if (dx && dz && (!free(z * w + nx) || !free(nz * w + x))) continue;
        const g = gScore[i]! + (dx && dz ? Math.SQRT2 : 1);
        if (g < gScore[n]!) {
          gScore[n] = g;
          fScore[n] = g + guess(n);
          came[n] = i;
          heap.push(n);
        }
      }
  }
  if (!found) return [to];

  const cells: number[] = [];
  for (let i = goal; i !== -1; i = came[i]!) cells.unshift(i);
  const centre = (i: number): Point => ({
    x: minX + ((i % w) + 0.5) * RES,
    z: minZ + (Math.floor(i / w) + 0.5) * RES,
  });
  const clearBetween = (a: Point, b: Point) => {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (RES * 0.4));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (!free(cellOf({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }))) return false;
    }
    return true;
  };
  // Pull the path straight in one pass: keep heading for the next point while the way from the
  // last turn to the one after it is clear; turn only where it isn't.
  const points = [from, ...cells.slice(1, -1).map(centre), to];
  const out: Point[] = [];
  let anchor = from;
  for (let i = 1; i < points.length; i++) {
    const last = i === points.length - 1;
    if (last || !clearBetween(anchor, points[i + 1]!)) {
      out.push(points[i]!);
      anchor = points[i]!;
    }
  }
  return out;
}
