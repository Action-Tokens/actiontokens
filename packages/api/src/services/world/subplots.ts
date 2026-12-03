import type { Db } from "@actiontokens/db";

/** A plot splits into a 4×4 grid of subplots its owner can keep or lease out. */
export const SUBPLOT_COLUMNS = 4;
export const SUBPLOT_COUNT = SUBPLOT_COLUMNS * SUBPLOT_COLUMNS;

export type SubplotState = "kept" | "listed" | "reserved" | "leased";

export type Subplot = {
  index: number;
  state: SubplotState;
  /** The lease on offer or agreed (listed, reserved, leased). */
  lease: { price: string; asset: "ACTION" | "USDC"; termDays: number } | null;
  /** Who leases it (leased only). */
  tenant: { wallet: string; name: string | null; endsAt: Date | null } | null;
};

export type SubplotRow = {
  index: number;
  state: string;
  price: { toString(): string } | null;
  asset: string | null;
  termDays: number | null;
  tenantWallet: string | null;
  tenantName: string | null;
  endsAt: Date | null;
};

const STATES = new Set(["listed", "reserved", "leased"]);

/** Stored rows → all 16 subplots, with the ones nobody touched as kept by the owner. */
export function toSubplots(rows: SubplotRow[], now = new Date()): Subplot[] {
  const byIndex = new Map(rows.map((row) => [row.index, row]));
  return Array.from({ length: SUBPLOT_COUNT }, (_, index): Subplot => {
    const row = byIndex.get(index);
    // A lease that has run out is the owner's again.
    const expired = row?.state === "leased" && row.endsAt && row.endsAt < now;
    if (!row || !STATES.has(row.state) || expired)
      return { index, state: "kept", lease: null, tenant: null };
    const lease =
      row.price && row.termDays
        ? {
            price: row.price.toString(),
            asset: row.asset === "USDC" ? ("USDC" as const) : ("ACTION" as const),
            termDays: row.termDays,
          }
        : null;
    return {
      index,
      state: row.state as SubplotState,
      lease,
      tenant:
        row.state === "leased" && row.tenantWallet
          ? { wallet: row.tenantWallet, name: row.tenantName, endsAt: row.endsAt }
          : null,
    };
  });
}

/** Made-up subplots for the preview district, so the inside of a plot has something to show. */
export function demoSubplotRows(plotNumber: number): SubplotRow[] {
  const rows: SubplotRow[] = [];
  for (let index = 0; index < SUBPLOT_COUNT; index++) {
    const roll = (Math.imul(plotNumber * 31 + index, 2654435761) >>> 0) % 100;
    if (roll < 55) continue;
    const state = roll < 78 ? "listed" : roll < 85 ? "reserved" : "leased";
    rows.push({
      index,
      state,
      price: { toString: () => String(50 + (roll % 9) * 25) },
      asset: roll % 3 === 0 ? "USDC" : "ACTION",
      termDays: [7, 30, 90][roll % 3]!,
      tenantWallet: state === "leased" ? `GTENANT${String(roll).padStart(49, "X")}` : null,
      tenantName:
        state === "leased"
          ? ["Nova Café", "Red Dust Studio", "Crater Gym", "Olympus Books"][roll % 4]!
          : null,
      endsAt: state === "leased" ? new Date(Date.now() + ((roll % 20) + 3) * 86_400_000) : null,
    });
  }
  return rows;
}

/** One plot's 16 subplots. */
export async function loadSubplots(
  db: Pick<Db, "worldSubplot">,
  plotNumber: number,
  demo: boolean,
): Promise<Subplot[]> {
  if (demo) return toSubplots(demoSubplotRows(plotNumber));
  const rows = await db.worldSubplot.findMany({
    where: { plotNumber },
    select: {
      index: true,
      state: true,
      price: true,
      asset: true,
      termDays: true,
      tenantWallet: true,
      tenantName: true,
      endsAt: true,
    },
  });
  return toSubplots(rows);
}
