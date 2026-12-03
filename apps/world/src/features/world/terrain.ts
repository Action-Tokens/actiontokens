import {
  type Bounds,
  boundsOf,
  landOf,
  LIFT_HERE,
  LOT_TOP_Y,
  type Plot,
  PAVE,
  PAVE_Y,
  GROUND_Y,
  toWorld,
  walkLimit,
} from "./layout";
import {
  type Area,
  areaOf,
  blockedAt,
  type Box,
  type Piece,
  PITCH,
  plotBoxes,
  blockBoxes,
  subplotBlockArea,
  surfaceAt,
} from "./build";
import type { Surface } from "./sound";
import { ARENA, ENTRY_Z, onSubplot, SUB_LIFT, SUB_TOP_Y, subplotAt } from "./interior";

/**
 * The ground the player walks on: the settlement outside, or the inside of one plot. The player
 * asks it where to arrive, how high the floor is under their feet, and tells it where they are.
 */
export type Terrain = {
  /** A new key means a new place: the player arrives again. */
  key: string;
  bounds: Bounds;
  limit: Bounds;
  /** Where to arrive; `drop` falls from the sky. */
  arrive: () => { x: number; z: number; heading: number; drop: boolean };
  /**
   * The floor's height here for feet at `y` (built floors overhead don't count), after
   * reporting what's underfoot.
   */
  step: (x: number, z: number, y: number) => number;
  /** What the last step was on, for the sound of the feet. */
  underfoot: () => Surface;
  /** Whether something solid stops a player at (x, z) whose feet are at `y`. */
  solid?: (x: number, z: number, y: number) => boolean;
};

/** The settlement: the plots (merged into blocks per owner) on kerbed bases, on open ground. */
export function settlementTerrain(
  plots: Plot[],
  opts: {
    onPlot: (number: number | null) => void;
    current: () => number | null;
    /** What's built on each plot (read every step, so edits apply at once). */
    builds: () => Record<number, Piece[]>;
    /** Coming back out of a plot: arrive on it. */
    returnTo: () => number | null;
    /** Where to start a visit (the visitor's own plot), or null for the middle of the county. */
    start: () => Plot | null;
  },
): Terrain {
  const bounds = boundsOf(plots);
  const land = landOf(plots);
  // The plots of each block, to tell whether anything is built anywhere on it.
  const estates = new Map<number, Plot[]>();
  plots.forEach((p, i) => {
    const e = land.estate[i]!;
    estates.set(e, [...(estates.get(e) ?? []), p]);
  });
  // What's built on each block, as solid parts, worked out again only when its pieces change.
  const areas = new Map<number, Area>();
  const solids = new Map<number, { from: (Piece[] | undefined)[]; boxes: Box[] }>();
  const boxesFor = (plot: Plot, builds: Record<number, Piece[]>) => {
    const e = land.estate[land.indexOf(plot)]!;
    let area = areas.get(e);
    if (!area) areas.set(e, (area = areaOf(land, plot)));
    const from = area.plots.map((p) => builds[p.number]);
    if (!from.some((pieces) => pieces?.length)) return null;
    const cached = solids.get(e);
    if (cached && cached.from.every((pieces, i) => pieces === from[i])) return cached.boxes;
    const a = area;
    const boxes = a.plots.flatMap((p) =>
      plotBoxes(p, builds[p.number] ?? [], (piece) =>
        a.on(p.gridX * PITCH + piece.i, p.gridY * PITCH + piece.j),
      ),
    );
    solids.set(e, { from, boxes });
    return boxes;
  };
  const estateBuilt = (plot: Plot, builds: Record<number, Piece[]>) =>
    (estates.get(land.estate[land.indexOf(plot)]!) ?? []).some(
      (p) => (builds[p.number]?.length ?? 0) > 0,
    );
  let surface: Surface = "sand";
  return {
    key: "settlement",
    bounds,
    limit: walkLimit(bounds),
    arrive: () => {
      const back = plots.find((p) => p.number === opts.returnTo());
      if (back) {
        const { x, z } = toWorld(back.gridX, back.gridY);
        return { x, z, heading: Math.PI, drop: false };
      }
      // A visit starts on the road beside the visitor's own plot, facing it; anyone else starts
      // on the road between plots 0, 0 and -1, 0, in the middle of the county.
      const own = opts.start();
      if (own) {
        const c = toWorld(own.gridX, own.gridY);
        const w = toWorld(own.gridX - 1, own.gridY);
        // Halfway across the street (or avenue) on its west side, facing east onto the plot.
        return { x: (c.x + w.x) / 2, z: c.z, heading: Math.PI / 2, drop: true };
      }
      const a = toWorld(0, 0);
      const b = toWorld(-1, 0);
      return { x: (a.x + b.x) / 2, z: a.z, heading: Math.PI / 2, drop: true };
    },
    step: (x, z, y) => {
      const plot = land.at(x, z);
      const here = plot && land.at(x, z, 0.1) ? plot.number : null;
      if (opts.current() !== here) opts.onPlot(here);
      if (plot) {
        surface = "tile";
        // Standing on a block lifts all of it, unless something is built on it.
        const builds = opts.builds();
        const ground = LOT_TOP_Y + (here && !estateBuilt(plot, builds) ? LIFT_HERE : 0);
        const boxes = boxesFor(plot, builds);
        const built = boxes ? surfaceAt(boxes, x, z, y) : null;
        return built !== null && built > ground ? built : ground;
      }
      // The pavement ring round each plot is a kerb up from the street.
      const kerb = land.at(x, z, -PAVE);
      surface = kerb ? "pave" : "sand";
      return kerb ? PAVE_Y : GROUND_Y;
    },
    underfoot: () => surface,
    solid: (x, z, y) => {
      // Near a plot (its pavement included), what's built on its block.
      const plot = land.at(x, z, -PAVE);
      const boxes = plot && boxesFor(plot, opts.builds());
      return !!boxes && blockedAt(boxes, x, z, y);
    },
  };
}

/** Inside one plot: its arena of 16 subplots, entered from the south. */
export function interiorTerrain(
  plotNumber: number,
  opts: {
    onSubplot: (index: number | null) => void;
    current: () => number | null;
    /** The subplots grouped into blocks (side by side, one holder), and what's built on them. */
    subBlocks: () => number[][];
    subBuilds: () => Record<number, Piece[]>;
  },
): Terrain {
  const bounds = { minX: -ARENA, maxX: ARENA, minZ: -ARENA, maxZ: ARENA };
  let surface: Surface = "sand";
  // The blocks' areas and what's built on them as solid parts, worked out again only when the
  // blocks or the builds change.
  let cache: { blocks: unknown; builds: unknown; areas: Area[]; boxes: Box[] } | null = null;
  const now = () => {
    const blocks = opts.subBlocks();
    const builds = opts.subBuilds();
    if (cache?.blocks !== blocks || cache.builds !== builds) {
      const areas = blocks.map((m) => subplotBlockArea(m));
      cache = { blocks, builds, areas, boxes: areas.flatMap((a) => blockBoxes(a, builds)) };
    }
    return cache;
  };
  // Whether a point is on a subplot, or on the path merged into a block between two.
  const onLand = (x: number, z: number) => {
    const { areas } = now();
    const first = areas[0];
    if (!first) return false;
    const { gi, gj } = first.cellAt(x, z);
    return areas.some((a) => a.on(gi, gj));
  };
  return {
    key: `plot-${plotNumber}`,
    bounds,
    // On the arena floor (the way out is the HUD's "Leave plot", or Esc).
    limit: { minX: -29, maxX: 29, minZ: -31, maxZ: ENTRY_Z + 2 },
    arrive: () => ({ x: 0, z: ENTRY_Z, heading: Math.PI, drop: false }),
    step: (x, z, y) => {
      const index = subplotAt(x, z);
      const standing = index !== null && onSubplot(x, z, index, 0.15) ? index : null;
      if (opts.current() !== standing) opts.onSubplot(standing);
      const land = onLand(x, z);
      surface = land ? "tile" : "sand";
      const ground = land ? SUB_TOP_Y : 0;
      const built = surfaceAt(now().boxes, x, z, y);
      return built !== null && built > ground ? built : ground;
    },
    underfoot: () => surface,
    solid: (x, z, y) => blockedAt(now().boxes, x, z, y),
  };
}
