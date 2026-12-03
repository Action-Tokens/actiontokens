import type { Db } from "@actiontokens/db";

/**
 * The project's master wallet. It holds every plot nobody has claimed yet, so a plot sitting in it
 * is unclaimed: an empty lot, not counted as owned (same wallet as the old Actionverse).
 */
export const PLOT_MASTER_WALLET = "GDZ4SHUHW2CKBIHID2X57V6YXCGJAPE7IOTZLQEFHSBE7EVULF6K5HAS";

export type PlotState = "owned" | "unclaimed" | "unissued" | "unresolved";

export type PlotRow = {
  number: number;
  code: string;
  issuer: string;
  gridX: number;
  gridY: number;
  ownerWallet: string | null;
  imageUrl: string | null;
  /** The owner's pictures on the building's sides, as stored (checked before use). */
  facades?: unknown;
  status: string;
};

export const SIDES = ["north", "east", "south", "west"] as const;
export type Side = (typeof SIDES)[number];
export type Facades = Partial<Record<Side, string>>;

/** The stored facades, keeping only real https picture addresses on known sides. */
export function facadesOf(stored: unknown): Facades {
  if (!stored || typeof stored !== "object") return {};
  const out: Facades = {};
  for (const side of SIDES) {
    const url = (stored as Record<string, unknown>)[side];
    if (typeof url === "string" && /^https:\/\/\S+$/.test(url)) out[side] = url;
  }
  return out;
}

/** One plot as the world draws it. Positions are grid cells; the client turns them into metres. */
export type WorldPlot = {
  number: number;
  code: string;
  issuer: string;
  gridX: number;
  gridY: number;
  /** Where it is on the map: its column and row, as the live Actionverse shows it ("3, -5"). */
  ref: string;
  state: PlotState;
  owner: string | null;
  /** The picture on its floor, or null to show the plot's code. Only an owned plot's. */
  imageUrl: string | null;
  /** The owner's pictures on the sides of its building (an owned plot's; empty when none). */
  facades: Facades;
  /** How many plots the owner holds (0 when there is no owner). */
  ownerPlots: number;
  /** 0–5, stable per owner, so one wallet's plots share a colour. */
  hue: number;
};

export type WorldDistrict = {
  plots: WorldPlot[];
  owners: number;
  claimed: number;
  /** True when no plots are stored yet and this is a generated preview district. */
  demo: boolean;
};

const HUES = 6;

/**
 * A plot's map position, as the live Actionverse shows it ("Map 3, -5") and the NFT is named on
 * Litemint ("PLOT (3, -5)"): its grid column and row.
 */
export const gridRef = (gridX: number, gridY: number) => `${gridX}, ${gridY}`;

/** A small stable hash, so an owner's colour never changes between visits. */
export function hueOf(wallet: string): number {
  let h = 2166136261;
  for (let i = 0; i < wallet.length; i++) h = Math.imul(h ^ wallet.charCodeAt(i), 16777619);
  return (h >>> 0) % HUES;
}

function stateOf(row: PlotRow): PlotState {
  if (row.status === "unissued" || row.status === "unresolved") return row.status;
  if (!row.ownerWallet || row.ownerWallet === PLOT_MASTER_WALLET) return "unclaimed";
  return "owned";
}

/** Stored rows → the district: states, owner counts and colours. */
export function toDistrict(rows: PlotRow[], demo = false): WorldDistrict {
  const counts = new Map<string, number>();
  const states = rows.map((row) => {
    const state = stateOf(row);
    if (state === "owned") counts.set(row.ownerWallet!, (counts.get(row.ownerWallet!) ?? 0) + 1);
    return state;
  });
  const plots = rows.map((row, i): WorldPlot => {
    const state = states[i]!;
    const owner = state === "owned" ? row.ownerWallet : null;
    return {
      number: row.number,
      code: row.code,
      issuer: row.issuer,
      gridX: row.gridX,
      gridY: row.gridY,
      ref: gridRef(row.gridX, row.gridY),
      state,
      owner,
      imageUrl: owner ? row.imageUrl : null,
      facades: owner ? facadesOf(row.facades) : {},
      ownerPlots: owner ? (counts.get(owner) ?? 0) : 0,
      hue: owner ? hueOf(owner) : 0,
    };
  });
  return {
    plots,
    owners: counts.size,
    claimed: states.filter((state) => state === "owned").length,
    demo,
  };
}

const DEMO_ISSUER = "GDEMOPLOTISSUERXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX";

/** Two real sets of facade pictures (the old Actionverse's plots 289 and 407), for the preview. */
const FACADES_BASE =
  "https://tlsdfqvhquqpitbrrgzx.supabase.co/storage/v1/object/public/plot-facades";
const DEMO_FACADES: Facades[] = [
  {
    north: `${FACADES_BASE}/289/north-9edf53d67847.jpg`,
    east: `${FACADES_BASE}/289/east-a52798fca969.jpg`,
    south: `${FACADES_BASE}/289/south-1ceb49a2d825.jpg`,
    west: `${FACADES_BASE}/289/west-2418d68baf5b.jpg`,
  },
  Object.fromEntries(SIDES.map((side) => [side, `${FACADES_BASE}/407/${side}-16dd72acacf0.jpg`])),
];

/**
 * A preview district for a database with no plots yet (a fresh dev setup): a 20×16 grid, some
 * owners holding clusters, the rest unclaimed. Clearly flagged `demo`, never mixed with real rows.
 */
export function demoRows(): PlotRow[] {
  const rows: PlotRow[] = [];
  const owners = Array.from({ length: 24 }, (_, i) => `GDEMO${String(i).padStart(51, "A")}`);
  let n = 1;
  for (let y = -8; y < 8; y++) {
    for (let x = -10; x < 10; x++) {
      // Owners hold blocks of neighbouring plots (2×2 at most), so some land is merged; a few
      // plots in a block stay free.
      const hash = (a: number, b: number) =>
        Math.imul((a * 73856093) ^ (b * 19349663), 2654435761) >>> 0;
      const block = hash(x >> 1, y >> 1);
      const owner =
        block % 100 < 62 && hash(x, y) % 100 < 82 ? owners[(block >> 8) % owners.length]! : null;
      rows.push({
        number: n,
        code: `PLOT${String(n).padStart(5, "0")}`,
        issuer: DEMO_ISSUER,
        gridX: x,
        gridY: y,
        ownerWallet: owner ?? PLOT_MASTER_WALLET,
        imageUrl: null,
        status: "owned",
      });
      n++;
    }
  }
  // The owned plots nearest the middle show the facade pictures.
  const near = rows
    .filter((row) => row.ownerWallet !== PLOT_MASTER_WALLET)
    .sort((a, b) => Math.hypot(a.gridX, a.gridY) - Math.hypot(b.gridX, b.gridY));
  DEMO_FACADES.forEach((facades, i) => {
    if (near[i * 3]) near[i * 3]!.facades = facades;
  });
  return rows;
}

/** Every plot with its owner. Only public facts: number, asset, grid position, owning wallet. */
export async function loadDistrict(db: Pick<Db, "worldPlot">): Promise<WorldDistrict> {
  const rows = await db.worldPlot
    .findMany({
      orderBy: { number: "asc" },
      select: {
        number: true,
        code: true,
        issuer: true,
        gridX: true,
        gridY: true,
        ownerWallet: true,
        imageUrl: true,
        facades: true,
        status: true,
      },
    })
    // Before the world_plots migration is applied (a dev database), show the preview district.
    .catch((error: unknown) => {
      if (process.env.NODE_ENV !== "production" && (error as { code?: string }).code === "P2021")
        return [];
      throw error;
    });
  if (rows.length === 0 && process.env.NODE_ENV !== "production")
    return toDistrict(demoRows(), true);
  return toDistrict(rows);
}
