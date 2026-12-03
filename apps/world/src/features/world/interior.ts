/**
 * Inside a plot: an arena with its 16 subplots as squares in four rows of four, the entry at the
 * south edge. The arena is drawn on its own, at the world's origin, while the settlement is
 * hidden.
 */
export const SUB_COLUMNS = 4;
export const SUB_COUNT = SUB_COLUMNS * SUB_COLUMNS;
/** Half a subplot's side: a 9.6 m square (four 2.4 m build cells), room for a building and yard. */
export const SUB_HALF = 4.8;
/**
 * The path between neighbouring subplots: one build cell wide, so subplots one holder has side
 * by side line up on one grid and merge into one block, the path between them included (like
 * plots in the city).
 */
export const SUB_GAP = 2.4;
/** Build cells across a subplot, and from one subplot to the next (subplot + path). */
export const SUB_CELLS = 4;
export const SUB_PITCH = 5;
const SUB_STEP = SUB_HALF * 2 + SUB_GAP;
/** The arena's half-width. */
export const ARENA = 36;
/** Where a visitor arrives, at the south of the arena; the plot's plaque lies just ahead of it. */
export const ENTRY_Z = 29;
export const PLAQUE_Z = 24;
/** Heights: a subplot's top (all are flat, like the plots outside), and no lift underfoot. */
export const SUB_TOP_Y = 0.5;
export const SUB_LIFT = 0;
/** The grid's centre is a little north of the arena's, leaving room for the plaque. */
const OFFSET_Z = -3;

/** A subplot's centre, row 0 at the north; the grid is centred on the origin. */
export function subplotCentre(index: number) {
  const col = index % SUB_COLUMNS;
  const row = Math.floor(index / SUB_COLUMNS);
  return {
    x: (col - (SUB_COLUMNS - 1) / 2) * SUB_STEP,
    z: (row - (SUB_COLUMNS - 1) / 2) * SUB_STEP + OFFSET_Z,
  };
}

/** Whether a point is on a subplot's square (`margin` in from its edge). */
export function onSubplot(x: number, z: number, index: number, margin = 0) {
  const c = subplotCentre(index);
  const r = SUB_HALF - margin;
  return Math.abs(x - c.x) <= r && Math.abs(z - c.z) <= r;
}

/**
 * The subplot under a point, or null off the grid. The paths between subplots count as the
 * nearest one, so walking across the grid doesn't drop into every gap.
 */
export function subplotAt(x: number, z: number): number | null {
  const span = (SUB_COLUMNS / 2) * SUB_STEP - SUB_GAP / 2;
  if (Math.abs(x) > span || Math.abs(z - OFFSET_Z) > span) return null;
  const col = Math.min(SUB_COLUMNS - 1, Math.floor((x + span + SUB_GAP / 2) / SUB_STEP));
  const row = Math.min(SUB_COLUMNS - 1, Math.floor((z - OFFSET_Z + span + SUB_GAP / 2) / SUB_STEP));
  return row * SUB_COLUMNS + col;
}

/**
 * A subplot's name, as the live Actionverse numbers them (1–16, row by row from the north-west),
 * with its plot's map position: "Subplot 7 · 3, -5".
 */
export const subplotRef = (plotRef: string, index: number) => `Subplot ${index + 1} · ${plotRef}`;

/** The north-west corner of subplot 0, where the subplots' shared build grid starts. */
export function subGridOrigin() {
  const c = subplotCentre(0);
  return { x: c.x - SUB_HALF, z: c.z - SUB_HALF };
}

/** A subplot's column and row (0–3). */
export const subplotColRow = (index: number) => ({
  col: index % SUB_COLUMNS,
  row: Math.floor(index / SUB_COLUMNS),
});
