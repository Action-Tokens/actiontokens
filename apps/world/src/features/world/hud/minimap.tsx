"use client";

import {
  Crosshair,
  ExternalLink,
  LocateFixed,
  Maximize2,
  Minus,
  Navigation,
  Plus,
  Rocket,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  assetUrl,
  boundsOf,
  OWNER_COLOURS,
  PAVE,
  PAVE_R,
  type Plot,
  landOf,
  shortWallet,
} from "../layout";
import { COUNTY, placesOf, regionsOf } from "../regions";
import { live, useWorld } from "../store";
import { drawMap, drawPlayer, fitCanvas, MAP, type MapView, toMap } from "./map-draw";
import { HudButton, Panel } from "./panel";

const SIZE = 196;
const ZOOMS = [1.2, 2, 3.2];

/**
 * The radar in the corner: the streets and plots round the player, north up, the player's arrow
 * in the middle. Click a plot to pick it; the expand button (or M) opens the full map.
 */
export function Minimap({ plots, me, place }: { plots: Plot[]; me: string | null; place: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bounds = useMemo(() => boundsOf(plots), [plots]);
  const index = useMemo(() => landOf(plots), [plots]);
  const [zoom, setZoom] = useState(1);
  const select = useWorld((s) => s.select);
  const setMapOpen = useWorld((s) => s.setMapOpen);

  // Redrawn as the player moves or turns (not every frame: drawing hundreds of plots on a 2D
  // canvas is real work), without React.
  useEffect(() => {
    let frame = 0;
    let drawn = "";
    const draw = () => {
      const el = canvas.current;
      const { selected, highlightMine, builds } = useWorld.getState();
      const now = `${Math.round(live.player.x * 4)},${Math.round(live.player.z * 4)},${Math.round(
        live.orbit.yaw * 40,
      )},${Math.round(live.player.heading * 20)},${selected},${highlightMine},${Object.keys(builds).length}`;
      if (el && now !== drawn) {
        drawn = now;
        const ctx = fitCanvas(el, SIZE, SIZE);
        const v: MapView = {
          width: SIZE,
          height: SIZE,
          fx: live.player.x,
          fz: live.player.z,
          scale: ZOOMS[zoom]!,
        };
        drawMap(ctx, v, { land: index, bounds, me, onlyMine: highlightMine, selected });
        drawPlayer(ctx, v, live.player, live.orbit.yaw, 0.9);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [index, bounds, me, zoom]);

  return (
    <Panel className="w-[calc(196px+1rem)] p-2">
      <div className="mb-1.5 flex items-center gap-1 px-1">
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-white/70">
          {place}
        </span>
        <button
          type="button"
          aria-label="Zoom the minimap out"
          onClick={() => setZoom((z) => Math.max(0, z - 1))}
          disabled={zoom === 0}
          className="grid size-6 place-items-center rounded-md text-white/70 hover:bg-white/10 disabled:opacity-30"
        >
          <Minus className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Zoom the minimap in"
          onClick={() => setZoom((z) => Math.min(ZOOMS.length - 1, z + 1))}
          disabled={zoom === ZOOMS.length - 1}
          className="grid size-6 place-items-center rounded-md text-white/70 hover:bg-white/10 disabled:opacity-30"
        >
          <Plus className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Open the map"
          title="Open the map (M)"
          onClick={() => setMapOpen(true)}
          className="grid size-6 place-items-center rounded-md text-white/70 hover:bg-white/10"
        >
          <Maximize2 className="size-3.5" />
        </button>
      </div>
      <div className="relative overflow-hidden rounded-xl" style={{ width: SIZE, height: SIZE }}>
        <canvas
          ref={canvas}
          className="absolute inset-0 cursor-pointer"
          style={{ width: SIZE, height: SIZE }}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const v = {
              width: SIZE,
              height: SIZE,
              fx: live.player.x,
              fz: live.player.z,
              scale: ZOOMS[zoom]!,
            };
            const at = toMap(v, e.clientX - rect.left, e.clientY - rect.top);
            const plot = index.at(at.x, at.z, -PAVE);
            if (plot) select(plot.number);
          }}
        />
        <span className="pointer-events-none absolute top-1.5 left-1/2 -translate-x-1/2 rounded bg-black/50 px-1 text-[9px] font-bold text-white/80">
          N
        </span>
      </div>
    </Panel>
  );
}

/**
 * The full map: the whole county to drag and zoom, with district and city names. Hover a plot to
 * see it, click to pick it, then walk there by street or travel there at once.
 */
export function WorldMap({
  plots,
  me,
  onWalk,
  onTravel,
}: {
  plots: Plot[];
  me: string | null;
  onWalk: (plot: Plot) => void;
  onTravel: (plot: Plot) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bounds = useMemo(() => boundsOf(plots), [plots]);
  const regions = useMemo(
    () => regionsOf(plots, PAVE_R).filter((r) => r.level !== "local"),
    [plots],
  );
  const index = useMemo(() => landOf(plots), [plots]);
  const setMapOpen = useWorld((s) => s.setMapOpen);
  const highlightMine = useWorld((s) => s.highlightMine);
  const toggleHighlightMine = useWorld((s) => s.toggleHighlightMine);
  const [picked, setPicked] = useState<Plot | null>(null);
  const [hover, setHover] = useState<{ plot: Plot; x: number; y: number } | null>(null);

  // The view lives in a ref (it changes on every drag and wheel step) and is drawn every frame.
  const view = useRef<MapView | null>(null);
  const fit = (width: number, height: number): MapView => ({
    width,
    height,
    fx: (bounds.minX + bounds.maxX) / 2,
    fz: (bounds.minZ + bounds.maxZ) / 2,
    scale: Math.min(
      width / (bounds.maxX - bounds.minX + 40),
      height / (bounds.maxZ - bounds.minZ + 40),
    ),
  });
  const focusPlayer = () => {
    if (view.current)
      view.current = { ...view.current, fx: live.player.x, fz: live.player.z, scale: 3 };
  };

  useEffect(() => {
    let frame = 0;
    let drawn = "";
    const draw = () => {
      const el = canvas.current;
      const holder = box.current;
      const { width, height } = holder?.getBoundingClientRect() ?? { width: 0, height: 0 };
      const v = view.current;
      // Only when something on it changed: the view, the player, or what's picked.
      const now = `${width},${height},${v?.fx},${v?.fz},${v?.scale},${Math.round(live.player.x * 2)},${Math.round(
        live.player.z * 2,
      )},${Math.round(live.orbit.yaw * 30)},${useWorld.getState().highlightMine}`;
      if (el && holder && now !== drawn) {
        drawn = now;
        view.current ??= fit(width, height);
        view.current = { ...view.current, width, height };
        const ctx = fitCanvas(el, width, height);
        drawMap(ctx, view.current, {
          land: index,
          bounds,
          grid: true,
          me,
          onlyMine: useWorld.getState().highlightMine,
          selected: picked?.number ?? null,
          hovered: hover?.plot.number ?? null,
          regions,
        });
        drawPlayer(ctx, view.current, live.player, live.orbit.yaw, 1.2);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fit reads the same bounds
  }, [plots, bounds, me, regions, picked, hover]);

  const zoomBy = (factor: number, sx?: number, sy?: number) => {
    const v = view.current;
    if (!v) return;
    const px = sx ?? v.width / 2;
    const py = sy ?? v.height / 2;
    const before = toMap(v, px, py);
    const scale = Math.min(12, Math.max(0.4, v.scale * factor));
    const next = { ...v, scale };
    const after = toMap(next, px, py);
    // Keep the point under the cursor where it was.
    view.current = { ...next, fx: v.fx + before.x - after.x, fz: v.fz + before.z - after.z };
  };

  // Drag to pan; a press that barely moves is a click.
  const drag = useRef<{ x: number; y: number; moved: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const plotAt = (sx: number, sy: number) => {
    if (!view.current) return null;
    const at = toMap(view.current, sx, sy);
    return index.at(at.x, at.z, -PAVE);
  };

  const local = (e: React.PointerEvent | React.WheelEvent) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const places = picked ? placesOf(picked.gridX, picked.gridY) : null;
  const colour = picked ? (picked.owner ? OWNER_COLOURS[picked.hue]! : MAP.freeEdge) : "";
  const counts = useMemo(() => {
    let free = 0;
    let mine = 0;
    const owners = new Set<string>();
    for (const p of plots) {
      if (p.state === "unclaimed") free++;
      if (me && p.owner === me) mine++;
      if (p.owner) owners.add(p.owner);
    }
    return { free, mine, owners: owners.size };
  }, [plots, me]);

  return (
    <div className="pointer-events-auto fixed inset-0 z-[45] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6">
      <div className="relative flex h-full w-full max-w-[1400px] flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#0c0f14]/90 text-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center gap-3 border-b border-white/8 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-2xl leading-none tracking-wide">{COUNTY}</h2>
            <p className="mt-1 text-xs text-white/55">
              {plots.length} plots · {counts.owners} owners · {counts.free} free
              {me ? ` · ${counts.mine} yours` : ""} · drag to move, scroll to zoom
            </p>
          </div>
          {me && (
            <HudButton active={highlightMine} onClick={toggleHighlightMine}>
              Only mine
            </HudButton>
          )}
          <HudButton
            onClick={() => setMapOpen(false)}
            aria-label="Close the map"
            className="px-2.5"
          >
            <X className="size-4" />
            <kbd className="rounded bg-white/10 px-1 font-mono text-[10px]">M</kbd>
          </HudButton>
        </div>

        {/* The map */}
        <div ref={box} className="relative min-h-0 flex-1">
          <canvas
            ref={canvas}
            className="absolute inset-0 h-full w-full touch-none"
            style={{ cursor: hover ? "pointer" : dragging ? "grabbing" : "grab" }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, moved: 0 };
              setDragging(true);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d && view.current) {
                const dx = e.clientX - d.x;
                const dy = e.clientY - d.y;
                d.moved += Math.abs(dx) + Math.abs(dy);
                d.x = e.clientX;
                d.y = e.clientY;
                view.current = {
                  ...view.current,
                  fx: view.current.fx - dx / view.current.scale,
                  fz: view.current.fz - dy / view.current.scale,
                };
                if (d.moved > 4) setHover(null);
                return;
              }
              const p = local(e);
              const plot = plotAt(p.x, p.y);
              setHover(plot ? { plot, x: p.x, y: p.y } : null);
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              drag.current = null;
              setDragging(false);
              if (d && d.moved < 6) {
                const p = local(e);
                setPicked(plotAt(p.x, p.y));
              }
            }}
            onPointerLeave={() => setHover(null)}
            onWheel={(e) => {
              const p = local(e);
              zoomBy(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
            }}
          />

          {/* Hover tooltip */}
          {hover && !picked && (
            <div
              className="pointer-events-none absolute z-10 rounded-lg border border-white/10 bg-black/80 px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lg"
              style={{ left: hover.x + 14, top: hover.y + 14 }}
            >
              <span className="font-semibold">{hover.plot.ref}</span>
              <span className="font-mono text-white/55">{hover.plot.code}</span>
              <span className="ml-2 text-white/60">
                {hover.plot.owner ? shortWallet(hover.plot.owner) : "Free to claim"}
              </span>
            </div>
          )}

          {/* Zoom and find-me */}
          <div className="absolute top-3 right-3 flex flex-col gap-1.5">
            {[
              { label: "Zoom in", icon: Plus, run: () => zoomBy(1.4) },
              { label: "Zoom out", icon: Minus, run: () => zoomBy(1 / 1.4) },
              { label: "Show where I am", icon: LocateFixed, run: focusPlayer },
              {
                label: "Show the whole county",
                icon: Crosshair,
                run: () => {
                  if (view.current) view.current = fit(view.current.width, view.current.height);
                },
              },
            ].map(({ label, icon: Icon, run }) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={label}
                onClick={run}
                className="grid size-9 place-items-center rounded-xl border border-white/10 bg-black/60 text-white/80 backdrop-blur hover:bg-black/80 hover:text-white"
              >
                <Icon className="size-4" />
              </button>
            ))}
          </div>

          {/* Legend */}
          <div className="absolute bottom-3 left-3 flex flex-wrap gap-x-3 gap-y-1 rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-[11px] text-white/75 backdrop-blur">
            <Key colour="#4dff2a" label="You / your plots" />
            <Key colour={OWNER_COLOURS[0]!} label="Owned (colour per owner)" />
            <Key colour={MAP.free} edge={MAP.freeEdge} label="Free to claim" />
            <Key colour="transparent" edge="#ffffff" label="Picked" />
          </div>

          {/* The picked plot */}
          {picked && places && (
            <div className="absolute right-3 bottom-3 w-[min(20rem,calc(100%-1.5rem))] overflow-hidden rounded-2xl border border-white/10 bg-[#0c0f14]/95 shadow-2xl">
              <div className="h-1.5" style={{ background: colour }} />
              <div className="p-4">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-3xl leading-none tracking-wide">
                      {picked.ref}
                      <span className="ml-2 align-middle font-mono text-xs tracking-normal text-white/50">
                        {picked.code}
                      </span>
                    </h3>
                    <p className="mt-1 truncate text-xs text-white/55">
                      {places.local.name} · {places.city.name} · {places.district.name}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={() => setPicked(null)}
                    className="grid size-7 place-items-center rounded-full bg-white/8 text-white/70 hover:bg-white/15"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
                <p className="mt-3 rounded-xl bg-white/5 px-3 py-2 text-sm text-white/75">
                  {picked.owner ? (
                    <>
                      <span className="font-mono">{shortWallet(picked.owner)}</span>
                      <span className="text-white/50">
                        {" "}
                        · holds {picked.ownerPlots} {picked.ownerPlots === 1 ? "plot" : "plots"}
                      </span>
                    </>
                  ) : (
                    "Free to claim"
                  )}
                </p>
                <div className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-2">
                  <button
                    type="button"
                    onClick={() => onWalk(picked)}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#4dff2a] text-sm font-semibold text-black hover:brightness-110"
                  >
                    <Navigation className="size-4" /> Walk here
                  </button>
                  <button
                    type="button"
                    onClick={() => onTravel(picked)}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white/10 text-sm font-medium hover:bg-white/16"
                  >
                    <Rocket className="size-4" /> Travel
                  </button>
                  <a
                    href={assetUrl(picked)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="View the NFT"
                    className="grid size-10 place-items-center rounded-xl bg-white/8 hover:bg-white/14"
                  >
                    <ExternalLink className="size-4" />
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Key({ colour, edge, label }: { colour: string; edge?: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span
        className="size-2.5 rounded-sm"
        style={{ background: colour, boxShadow: edge ? `inset 0 0 0 1.5px ${edge}` : undefined }}
      />
      {label}
    </span>
  );
}
