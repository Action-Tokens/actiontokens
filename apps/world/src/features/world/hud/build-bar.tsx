"use client";

import {
  AppWindow,
  ArrowDown,
  ArrowUp,
  Box,
  DoorOpen,
  Home,
  BrickWall,
  Check,
  Eraser,
  Flower2,
  Lamp,
  Loader2,
  RotateCw,
  Square,
  Trees,
  TrendingUp,
  Undo2,
  X,
} from "lucide-react";

import { MATERIALS, type PieceType } from "../build";
import { useWorld } from "../store";
import { Panel } from "./panel";

/** The hotbar: each piece with its key, Fortnite-style. */
export const TOOLS: { id: PieceType | "delete"; label: string; key: string; icon: typeof Box }[] = [
  { id: "wall", label: "Wall", key: "1", icon: BrickWall },
  { id: "door", label: "Door", key: "2", icon: DoorOpen },
  { id: "window", label: "Window", key: "3", icon: AppWindow },
  { id: "floor", label: "Floor", key: "4", icon: Square },
  { id: "stairs", label: "Stairs", key: "5", icon: TrendingUp },
  { id: "roof", label: "Roof", key: "6", icon: Home },
  { id: "crate", label: "Crate", key: "7", icon: Box },
  { id: "tree", label: "Tree", key: "8", icon: Trees },
  { id: "lamp", label: "Lamp", key: "9", icon: Lamp },
  { id: "plant", label: "Plant", key: "0", icon: Flower2 },
  { id: "delete", label: "Delete", key: "X", icon: Eraser },
];

export type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Build mode's controls, along the bottom: the plot and whether the build is saved (or that it's
 * practice, for a plot that isn't yours), the hotbar, the materials, and rotate, undo and done.
 * Everything also has a key; clicking the world (or F) places the piece.
 */
export function BuildBar({
  plotRef,
  count,
  limit,
  owner,
  save,
  onDone,
}: {
  /** The block's plots, e.g. "J14 + 3 plots". */
  plotRef: string;
  count: number;
  limit: number;
  /** Whether the visitor owns this plot (build mode only opens on their own plots). */
  owner: boolean;
  save: SaveState;
  onDone: () => void;
}) {
  const {
    tool,
    setTool,
    turn,
    rotateTool,
    material,
    setMaterial,
    undoBuild,
    history,
    buildUp,
    setBuildUp,
  } = useWorld();

  return (
    <div className="pointer-events-auto flex flex-col items-center gap-2">
      {/* What's being built, and whether it's kept */}
      <Panel className="flex items-center gap-2 px-3 py-1.5 text-xs">
        <span className="rounded-full bg-[#4dff2a] px-2 py-0.5 font-bold text-black">BUILD</span>
        <span className="font-semibold">{plotRef}</span>
        <span className="text-white/50">
          {count}/{limit} pieces
        </span>
        <span className="h-3 w-px bg-white/15" />
        {owner && (
          <span className="flex items-center gap-1 text-white/70">
            {save === "saving" ? (
              <>
                <Loader2 className="size-3 animate-spin" /> Saving…
              </>
            ) : save === "error" ? (
              <span className="text-amber-300">Couldn&apos;t save, will retry</span>
            ) : (
              <>
                <Check className="size-3 text-[#4dff2a]" /> Saved
              </>
            )}
          </span>
        )}
      </Panel>

      {/* The hotbar */}
      <Panel className="flex items-end gap-1 p-1.5">
        {TOOLS.map(({ id, label, key, icon: Icon }) => {
          const active = tool === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTool(id)}
              title={`${label} (${key})`}
              aria-pressed={active}
              className={`relative flex w-[3.25rem] flex-col items-center gap-0.5 rounded-xl px-1 pt-2 pb-1.5 text-[10px] font-semibold transition ${
                active
                  ? id === "delete"
                    ? "-translate-y-1 bg-red-500 text-white shadow-[0_0_18px_rgba(239,68,68,0.5)]"
                    : "-translate-y-1 bg-[#4dff2a] text-black shadow-[0_0_18px_rgba(77,255,42,0.45)]"
                  : "bg-white/6 text-white/80 hover:bg-white/12"
              }`}
            >
              <span className="absolute top-0.5 left-1 font-mono text-[9px] opacity-60">{key}</span>
              <Icon className="size-5" />
              {label}
            </button>
          );
        })}
      </Panel>

      {/* Material, rotate, undo, done */}
      <Panel className="flex items-center gap-1.5 p-1.5 text-xs">
        {MATERIALS.map((m, i) => (
          <button
            key={m.name}
            type="button"
            onClick={() => setMaterial(i)}
            title={`${m.name} (T cycles)`}
            aria-pressed={material === i}
            className={`flex items-center gap-1.5 rounded-lg px-2 py-1 ${
              material === i ? "bg-white/16 ring-1 ring-white/50" : "hover:bg-white/8"
            }`}
          >
            <span
              className="size-3.5 rounded-sm border border-black/40"
              style={{ background: m.colour }}
            />
            {m.name}
          </button>
        ))}
        <span className="mx-0.5 h-5 w-px bg-white/15" />
        {/* Build a level up or down from where you stand (a floor or roof overhead) */}
        <div className="flex items-center gap-0.5" title="Build a level up or down ([ and ])">
          <button
            type="button"
            onClick={() => setBuildUp(buildUp - 1)}
            disabled={buildUp <= -1}
            className="rounded-lg p-1 hover:bg-white/8 disabled:opacity-30"
            aria-label="Build a level lower"
          >
            <ArrowDown className="size-3.5" />
          </button>
          <span className="w-16 text-center text-[11px] text-white/80">
            {buildUp > 0 ? "Level up" : buildUp < 0 ? "Level down" : "This level"}
          </span>
          <button
            type="button"
            onClick={() => setBuildUp(buildUp + 1)}
            disabled={buildUp >= 1}
            className="rounded-lg p-1 hover:bg-white/8 disabled:opacity-30"
            aria-label="Build a level higher"
          >
            <ArrowUp className="size-3.5" />
          </button>
        </div>
        <span className="mx-0.5 h-5 w-px bg-white/15" />
        <button
          type="button"
          onClick={rotateTool}
          title="Rotate (R)"
          className="flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-white/8"
        >
          <RotateCw className="size-3.5" style={{ transform: `rotate(${turn * 90}deg)` }} />
          <kbd className="font-mono text-[10px] text-white/50">R</kbd>
        </button>
        <button
          type="button"
          onClick={undoBuild}
          disabled={history.length === 0}
          title="Undo (Ctrl+Z)"
          className="flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-white/8 disabled:opacity-35"
        >
          <Undo2 className="size-3.5" />
          <kbd className="font-mono text-[10px] text-white/50">⌃Z</kbd>
        </button>
        <span className="mx-0.5 h-5 w-px bg-white/15" />
        <button
          type="button"
          onClick={onDone}
          title="Done (B or Esc)"
          className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 font-semibold hover:bg-white/16"
        >
          <X className="size-3.5" /> Done
        </button>
      </Panel>
      <p className="rounded-full bg-black/45 px-3 py-1 text-[11px] text-white/70 backdrop-blur">
        Aim with the camera · <b>Click</b> or <b>F</b> to place · walk up floors and ramps to build
        higher
      </p>
    </div>
  );
}
