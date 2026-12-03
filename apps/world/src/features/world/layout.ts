import type { RouterOutputs } from "~/trpc/react";

/**
 * Where everything stands in the world (metres). Pure functions, so the scene, the maps and the
 * tests all agree. Plots are squares on a square grid, each its own lot with a street all round
 * it, so the streets make a grid and any plot can be reached from any other by road. Neighbouring
 * plots with the same owner merge into one block (a rectangle or an L), with no street between.
 */

export type District = RouterOutputs["world"]["district"];
export type Plot = District["plots"][number];

/** Half a plot's side: a plot is a 7.2 m square, about three people's height across. */
export const HALF = 3.6;
export const LOT = HALF * 2;
/** The pavement round each plot, and the street between two neighbouring plots' pavements. */
export const PAVE = 0.9;
export const STREET = 7.2;
/** Centre to centre, between neighbouring plots (in the same local area). */
export const CELL = LOT + STREET;
/** How far a plot's pavement reaches from its centre, along each axis. */
export const PAVE_R = HALF + PAVE;

/** How high a plot rises when someone stands on it, and when the pointer is over it. */
export const LIFT_HERE = 0.08;
export const LIFT_HOVER = 0.04;

/** One bright colour per owner hue (owner colours stay stable between visits). */
export const OWNER_COLOURS = ["#38bdf8", "#34d399", "#facc15", "#f472b6", "#a78bfa", "#fb923c"];

/**
 * Plots group into places, smallest first: a local area (4×4 plots), a city (2×2 local areas), a
 * district (2×2 cities), and the county (everything). Roads run between them, wider between
 * bigger places, so the land reads like a map: blocks, towns and regions.
 */
export const LOCAL_SIZE = 4;
export const CITY_SIZE = LOCAL_SIZE * 2;
export const DISTRICT_SIZE = CITY_SIZE * 2;
/** Extra road between neighbouring local areas, cities and districts (metres). */
const ROAD_LOCAL = 6;
const ROAD_CITY = 10;
const ROAD_DISTRICT = 24;

const roads = (cell: number) =>
  Math.floor(cell / LOCAL_SIZE) * ROAD_LOCAL +
  Math.floor(cell / CITY_SIZE) * ROAD_CITY +
  Math.floor(cell / DISTRICT_SIZE) * ROAD_DISTRICT;

/** A plot's centre in metres, roads included. */
export const toWorld = (gridX: number, gridY: number) => ({
  x: CELL * gridX + roads(gridX),
  z: CELL * gridY + roads(gridY),
});

/** Whether a world position is on a plot's square (`margin` metres in from its edge). */
export function onLot(x: number, z: number, gridX: number, gridY: number, margin = 0) {
  const c = toWorld(gridX, gridY);
  const r = HALF - margin;
  return Math.abs(x - c.x) <= r && Math.abs(z - c.z) <= r;
}

export type Rect = { minX: number; maxX: number; minZ: number; maxZ: number };

/** What a plot needs for the land: where it is, and who owns it (plots of one owner merge). */
export type LandPlot = Pick<Plot, "gridX" | "gridY"> & { owner?: string | null };

/**
 * The ground filled in between two merged plots: across (`h`, with the plot to the east), down
 * (`v`, with the plot to the south), or the square in the middle of four (`c`). `plots` are the
 * indices of the plots it joins; it belongs to the plot (gridX, gridY), the top-left one.
 */
export type Link = { kind: "h" | "v" | "c"; gridX: number; gridY: number; plots: number[] };

/**
 * A link's rectangle. `inner` is how far from a plot's centre it starts along the way it joins
 * (HALF: flush with the plots), `outer` how far it reaches across (HALF: as wide as a plot).
 */
export function linkRect(link: Link, inner: number, outer = inner): Rect {
  const a = toWorld(link.gridX, link.gridY);
  const b = toWorld(link.gridX + 1, link.gridY + 1);
  if (link.kind === "h")
    return { minX: a.x + inner, maxX: b.x - inner, minZ: a.z - outer, maxZ: a.z + outer };
  if (link.kind === "v")
    return { minX: a.x - outer, maxX: a.x + outer, minZ: a.z + inner, maxZ: b.z - inner };
  return { minX: a.x + inner, maxX: b.x - inner, minZ: a.z + inner, maxZ: b.z - inner };
}

const localOf = (gridX: number, gridY: number) =>
  `${Math.floor(gridX / LOCAL_SIZE)},${Math.floor(gridY / LOCAL_SIZE)}`;

/**
 * The land: every plot, the links that merge neighbouring plots of one owner (never across an
 * avenue, which runs between local areas), each plot's estate (the block it's part of), and a
 * lookup of the plot under any point. Lookups are bucketed by area: roads make the grid irregular,
 * so there's no direct formula.
 */
export function landOf<P extends LandPlot>(plots: P[]) {
  const cellKey = (x: number, y: number) => `${x},${y}`;
  const at = new Map(plots.map((p, i) => [cellKey(p.gridX, p.gridY), i]));
  const indexOf = new Map(plots.map((p, i) => [p, i]));
  const parent = plots.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const joins = (i: number | undefined, j: number | undefined) => {
    if (i === undefined || j === undefined) return false;
    const a = plots[i]!;
    const b = plots[j]!;
    return (
      !!a.owner && a.owner === b.owner && localOf(a.gridX, a.gridY) === localOf(b.gridX, b.gridY)
    );
  };

  const links: Link[] = [];
  plots.forEach((p, i) => {
    const east = at.get(cellKey(p.gridX + 1, p.gridY));
    const south = at.get(cellKey(p.gridX, p.gridY + 1));
    const corner = at.get(cellKey(p.gridX + 1, p.gridY + 1));
    if (joins(i, east)) {
      links.push({ kind: "h", gridX: p.gridX, gridY: p.gridY, plots: [i, east!] });
      parent[find(i)] = find(east!);
    }
    if (joins(i, south)) {
      links.push({ kind: "v", gridX: p.gridX, gridY: p.gridY, plots: [i, south!] });
      parent[find(i)] = find(south!);
    }
    if (joins(i, east) && joins(i, south) && joins(i, corner))
      links.push({ kind: "c", gridX: p.gridX, gridY: p.gridY, plots: [i, east!, south!, corner!] });
  });
  // Estates numbered 0…n-1, for arrays.
  const ids = new Map<number, number>();
  const estate = plots.map((_, i) => {
    const root = find(i);
    if (!ids.has(root)) ids.set(root, ids.size);
    return ids.get(root)!;
  });

  // Buckets of plots and links by area.
  const BUCKET = CELL * 1.5;
  type Item = { plot: number } | { link: Link };
  const buckets = new Map<string, Item[]>();
  const put = (x: number, z: number, item: Item) => {
    const k = cellKey(Math.floor(x / BUCKET), Math.floor(z / BUCKET));
    buckets.set(k, [...(buckets.get(k) ?? []), item]);
  };
  plots.forEach((p, i) => {
    const c = toWorld(p.gridX, p.gridY);
    put(c.x, c.z, { plot: i });
  });
  for (const link of links) {
    const r = linkRect(link, HALF);
    put((r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2, { link });
  }

  return {
    plots,
    links,
    /** Each plot's estate number (plots merged into one block share it). */
    estate,
    estateCount: ids.size,
    indexOf: (plot: P) => indexOf.get(plot) ?? -1,
    /** Whether two plots are merged with no street between them. */
    joined: (a: LandPlot, b: LandPlot) =>
      joins(at.get(cellKey(a.gridX, a.gridY)), at.get(cellKey(b.gridX, b.gridY))),
    /**
     * The plot under a point (`margin` metres in from the edge; negative reaches out, e.g. over
     * the pavement). Merged ground between plots counts as the nearest plot of the block.
     */
    at(x: number, z: number, margin = 0): P | null {
      const bx = Math.floor(x / BUCKET);
      const bz = Math.floor(z / BUCKET);
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++)
          for (const item of buckets.get(cellKey(bx + dx, bz + dz)) ?? []) {
            if ("plot" in item) {
              const p = plots[item.plot]!;
              if (onLot(x, z, p.gridX, p.gridY, margin)) return p;
              continue;
            }
            // A link stays flush with its plots whatever the margin, so there's never a gap.
            const r = linkRect(item.link, HALF + Math.min(margin, 0), HALF - margin);
            if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
            let best = item.link.plots[0]!;
            let bestD = Infinity;
            for (const i of item.link.plots) {
              const c = toWorld(plots[i]!.gridX, plots[i]!.gridY);
              const d = Math.hypot(x - c.x, z - c.z);
              if (d < bestD) [best, bestD] = [i, d];
            }
            return plots[best]!;
          }
      return null;
    },
  };
}

export type Land<P extends LandPlot = Plot> = ReturnType<typeof landOf<P>>;

/**
 * The pictures a plot's owner has put up (its floor picture and its old facades), shown on a
 * billboard beside the plot. Empty when there are none.
 */
export function picturesOf(plot: {
  imageUrl?: string | null;
  facades?: Record<string, string | undefined>;
}) {
  const urls = [plot.imageUrl, ...Object.values(plot.facades ?? {})].filter(
    (url): url is string => !!url,
  );
  return [...new Set(urls)];
}

/** A stable 0–1 number per seed, for variety that looks random but never changes. */
export function noise(n: number) {
  const h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return (Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0) / 0xffffffff;
}

export type Bounds = Rect;

/** The district's extent in metres, with a plot's margin around it. */
export function boundsOf(plots: Pick<Plot, "gridX" | "gridY">[]): Bounds {
  if (plots.length === 0) return { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const plot of plots) {
    const { x, z } = toWorld(plot.gridX, plot.gridY);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const pad = CELL;
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

/** Heights of the walkable surfaces: the open ground, pavement, and a plot's top. */
export const GROUND_Y = 0;
export const PAVE_Y = 0.3;
export const LOT_TOP_Y = 0.5;

/** How far anyone may walk: the plots plus a ring of open land around them. */
export function walkLimit(bounds: Bounds) {
  return {
    minX: bounds.minX - 25,
    maxX: bounds.maxX + 25,
    minZ: bounds.minZ - 25,
    maxZ: bounds.maxZ + 25,
  };
}

export const shortWallet = (wallet: string) => `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;

export const assetUrl = (plot: Pick<Plot, "code" | "issuer">) =>
  `https://stellar.expert/explorer/public/asset/${plot.code}-${plot.issuer}`;

export const walletUrl = (wallet: string) =>
  `https://stellar.expert/explorer/public/account/${wallet}`;
