import type { Db } from "@actiontokens/db";
import { AppError, ErrorCodes } from "@actiontokens/errors";
import { z } from "zod";

/**
 * The build sandbox: what plot owners build on their plots. A plot is a 3×3 grid of cells, up to
 * 4 levels high; each piece sits in a cell at a level, turned to one of 4 directions, in one of 3
 * materials. An owner of neighbouring plots builds on the ground between them too, so a piece kept
 * with a plot may sit in a cell just outside it (−3…5). The client lays the pieces out; the
 * server only checks they fit the grid and that the person saving owns the plot.
 */

/** A piece's cell, counted from its plot's corner: the plot is 0…2, the ground between plots ±3. */
export const CELL_MIN = -3;
export const CELL_MAX = 5;
export const BUILD_LEVELS = 4;
/** The most pieces one plot may hold. */
export const MAX_PIECES = 150;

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

export const pieceSchema = z.object({
  t: z.enum(PIECE_TYPES),
  i: z.number().int().min(CELL_MIN).max(CELL_MAX),
  j: z.number().int().min(CELL_MIN).max(CELL_MAX),
  l: z
    .number()
    .int()
    .min(0)
    .max(BUILD_LEVELS - 1),
  r: z.number().int().min(0).max(3),
  m: z.number().int().min(0).max(2),
});
export type Piece = z.infer<typeof pieceSchema>;

export const buildSchema = z.array(pieceSchema).max(MAX_PIECES);

/** The stored pieces, keeping only valid ones (a bad row never breaks the world). */
export function piecesOf(stored: unknown): Piece[] {
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((item) => {
    const piece = pieceSchema.safeParse(item);
    return piece.success ? [piece.data] : [];
  });
}

/** Every plot's build, for drawing the district. */
export async function loadBuilds(db: Pick<Db, "worldBuild">) {
  const rows = await db.worldBuild.findMany({ select: { plotNumber: true, pieces: true } });
  return rows
    .map((row) => ({ plot: row.plotNumber, pieces: piecesOf(row.pieces) }))
    .filter((build) => build.pieces.length > 0);
}

/** Saves a plot's build. Only the wallet that holds the plot may. */
export async function saveBuild(
  db: Pick<Db, "worldPlot" | "worldBuild">,
  wallet: string | null | undefined,
  plotNumber: number,
  pieces: Piece[],
) {
  const plot = await db.worldPlot.findUnique({
    where: { number: plotNumber },
    select: { ownerWallet: true },
  });
  if (!plot) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "No such plot." });
  if (!wallet || plot.ownerWallet !== wallet)
    throw new AppError(ErrorCodes.AUTH_FORBIDDEN, {
      message: "Only the plot's owner can save what's built on it.",
    });
  if (pieces.length === 0) {
    await db.worldBuild.deleteMany({ where: { plotNumber } });
    return { saved: 0 };
  }
  await db.worldBuild.upsert({
    where: { plotNumber },
    create: { plotNumber, pieces, updatedBy: wallet },
    update: { pieces, updatedBy: wallet },
  });
  return { saved: pieces.length };
}

/**
 * A subplot's build grid: 4×4 cells (a subplot is 9.6 m, cells are 2.4 m), plus the path cell on
 * each side, which a holder of neighbouring subplots builds on too (−1…4).
 */
export const SUBPLOT_CELLS = 4;
export const subplotPieceSchema = pieceSchema.extend({
  i: z.number().int().min(-1).max(SUBPLOT_CELLS),
  j: z.number().int().min(-1).max(SUBPLOT_CELLS),
});
export const subplotBuildSchema = z.array(subplotPieceSchema).max(MAX_PIECES);

/** Everything built on a plot's subplots, for drawing the inside of the plot. */
export async function loadSubplotBuilds(db: Pick<Db, "worldSubplotBuild">, plotNumber: number) {
  const rows = await db.worldSubplotBuild.findMany({
    where: { plotNumber },
    select: { index: true, pieces: true },
  });
  return rows
    .map((row) => ({
      index: row.index,
      pieces: piecesOf(row.pieces).filter(
        (p) => p.i >= -1 && p.i <= SUBPLOT_CELLS && p.j >= -1 && p.j <= SUBPLOT_CELLS,
      ),
    }))
    .filter((build) => build.pieces.length > 0);
}

/** Saves what's built on one subplot. Only the wallet that holds the plot may. */
export async function saveSubplotBuild(
  db: Pick<Db, "worldPlot" | "worldSubplotBuild">,
  wallet: string | null | undefined,
  plotNumber: number,
  index: number,
  pieces: Piece[],
) {
  const plot = await db.worldPlot.findUnique({
    where: { number: plotNumber },
    select: { ownerWallet: true },
  });
  if (!plot) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "No such plot." });
  if (!wallet || plot.ownerWallet !== wallet)
    throw new AppError(ErrorCodes.AUTH_FORBIDDEN, {
      message: "Only the plot's owner can build on its subplots.",
    });
  if (pieces.length === 0) {
    await db.worldSubplotBuild.deleteMany({ where: { plotNumber, index } });
    return { saved: 0 };
  }
  await db.worldSubplotBuild.upsert({
    where: { plotNumber_index: { plotNumber, index } },
    create: { plotNumber, index, pieces, updatedBy: wallet },
    update: { pieces, updatedBy: wallet },
  });
  return { saved: pieces.length };
}
