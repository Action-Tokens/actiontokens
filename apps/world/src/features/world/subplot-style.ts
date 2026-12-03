import type { RouterOutputs } from "~/trpc/react";

export type Subplot = RouterOutputs["world"]["subplots"][number];

/** How each subplot state looks and is named, shared by the arena, its signs and the HUD. */
export const SUBPLOT_STYLE: Record<
  Subplot["state"],
  {
    label: string;
    colour: string;
    ink: string;
    /** No longer used: all subplots are flat. */ raised: number;
  }
> = {
  kept: { label: "Kept by the owner", colour: "#f3ead9", ink: "#2a2420", raised: 0 },
  listed: { label: "Open for lease", colour: "#ffc93c", ink: "#2a1a00", raised: 0 },
  reserved: { label: "Reserved", colour: "#a5b4fc", ink: "#1b1f4b", raised: 0 },
  leased: { label: "Leased", colour: "#38bdf8", ink: "#05263a", raised: 0 },
};

export const leaseText = (s: Subplot) =>
  s.lease
    ? `${Number(s.lease.price).toLocaleString()} ${s.lease.asset === "USDC" ? "USDC" : "$ACTION"} · ${s.lease.termDays} days`
    : null;
