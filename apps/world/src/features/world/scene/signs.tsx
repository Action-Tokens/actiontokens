"use client";

import { Html } from "@react-three/drei";
import { Lock } from "lucide-react";

import { LIFT_HERE, OWNER_COLOURS, type Plot, toWorld } from "../layout";
import { buildLocked, useWorld } from "../store";

/**
 * Over the hexagon the player stands on: its code and "Enter", which goes straight inside to its
 * subplots (E on a keyboard, a tap on touch).
 */
export function EnterPrompt({ plots }: { plots: Plot[] }) {
  const here = useWorld((s) => s.here);
  const goInside = useWorld((s) => s.goInside);
  const startBuild = useWorld((s) => s.startBuild);
  const building = useWorld((s) => s.buildPlot !== null);
  const owns = useWorld((s) => here !== null && s.owned.has(here));
  const locked = useWorld(buildLocked);
  const plot = plots.find((p) => p.number === here);
  if (!plot || building) return null;
  const { x, z } = toWorld(plot.gridX, plot.gridY);
  return (
    <Html position={[x, 3.7 + LIFT_HERE, z]} center zIndexRange={[20, 0]}>
      <button
        type="button"
        onClick={goInside}
        className="animate-in fade-in zoom-in-95 flex items-center gap-2 rounded-full border border-[#4dff2a]/50 bg-black/70 py-1.5 pr-1.5 pl-3.5 text-sm whitespace-nowrap text-white shadow-[0_0_24px_rgba(77,255,42,0.35)] backdrop-blur-md"
      >
        <span className="font-semibold">{plot.ref}</span>
        <span className="font-mono text-xs text-white/60">{plot.code}</span>
        <span className="flex items-center gap-1.5 rounded-full bg-[#4dff2a] px-2.5 py-0.5 font-semibold text-black">
          <kbd className="hidden rounded bg-black/15 px-1 font-mono text-xs sm:inline">E</kbd> Enter
        </span>
        {owns && (
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              startBuild(plot.number);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") startBuild(plot.number);
            }}
            title={locked ? "Building is locked while following" : undefined}
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${
              locked ? "bg-white/8 text-white/50" : "bg-white/14 hover:bg-white/24"
            }`}
          >
            {locked ? (
              <Lock className="size-3.5" />
            ) : (
              <kbd className="hidden rounded bg-white/15 px-1 font-mono text-xs sm:inline">B</kbd>
            )}{" "}
            Build
          </span>
        )}
      </button>
    </Html>
  );
}

/** What each plot state is called. */
export const PLOT_STATE: Record<Plot["state"], string> = {
  owned: "Owned",
  unclaimed: "Free to claim",
  unissued: "Not issued yet",
  unresolved: "Owner unknown",
};

export const accentOf = (plot: Plot) => (plot.owner ? OWNER_COLOURS[plot.hue]! : "#4dff2a");
