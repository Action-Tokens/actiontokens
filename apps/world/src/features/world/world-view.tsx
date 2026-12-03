"use client";

import { Keyboard } from "lucide-react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { api } from "~/trpc/react";

import {
  type Area,
  areaOf,
  areaPieces,
  canPlace,
  cellUsed,
  clearCell,
  MAX_PIECES,
  type Piece,
  splitPieces,
  blockOf,
  blockPieces,
  splitBlock,
  subplotBlockArea,
  subplotBlocks,
  targetFor,
} from "./build";
import { BuildBar, type SaveState, TOOLS } from "./hud/build-bar";
import { InsidePanel, SubplotCard } from "./hud/inside";
import { FollowRequests, Notice, SocialStatus, VisitorCard } from "./hud/social";
import { LocationBar } from "./hud/location-bar";
import { BrandCard, Toolbar } from "./hud/top-bar";
import { Joystick } from "./hud/joystick";
import { Minimap, WorldMap } from "./hud/minimap";
import { Panel } from "./hud/panel";
import { PlotCard, spotOn } from "./hud/plot-card";
import { isTyping } from "./scene/player";
import { boundsOf, landOf } from "./layout";
import { placesOf } from "./regions";
import { usePresence } from "./presence";
import { sound, useSoundCues } from "./sound";
import { live, useWorld } from "./store";
import { navOf, routeTo } from "./streets";
import { hourOf, lightAt } from "./time";

// WebGL only runs in the browser.
const WorldScene = dynamic(() => import("./scene/world-scene").then((m) => m.WorldScene), {
  ssr: false,
});

/** Actionverse: the 3D district with its HUD around it. */
export function WorldView() {
  const district = api.world.district.useQuery(undefined, { staleTime: 60_000 });
  const me = api.world.me.useQuery(undefined, { staleTime: 60_000 });
  // Signing in or out (the connect-wallet dialog): re-read who's visiting, so their plots,
  // building and name in the world follow at once.
  const session = useSession();
  const utils = api.useUtils();
  useEffect(() => {
    if (session.status === "loading") return;
    void utils.world.me.invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- utils is stable
  }, [session.status, session.data?.user?.id]);
  const wallet = me.data?.wallet ?? null;
  const [ready, setReady] = useState(false);
  useSoundCues();
  // Reconnects on sign-in or out, so others see the new name.
  usePresence(session.status === "loading" ? null : (session.data?.user?.id ?? "guest"));
  const visitorOpen = useWorld(
    (s) => s.visitor !== null && s.others.some((o) => o.id === s.visitor),
  );
  const light = useLiveLight();
  const touch = useIsTouch();
  const { selected, select, goInside, leavePlot, walk, inside, subplot, here, moves, mapOpen } =
    useWorld();
  const buildPlot = useWorld((s) => s.buildPlot);
  const buildSub = useWorld((s) => s.buildSub);
  const subBuilds = useWorld((s) => s.subBuilds);
  const subBlocks = useWorld((s) => s.subBlocks);
  const builds = useWorld((s) => s.builds);

  // What everyone has built, kept in the store (edits in progress stay on top of it).
  const savedBuilds = api.world.builds.useQuery(undefined, { staleTime: 30_000 });
  useEffect(() => {
    if (savedBuilds.data) useWorld.getState().setSavedBuilds(savedBuilds.data);
  }, [savedBuilds.data]);
  const subplots = api.world.subplots.useQuery(
    { plot: inside ?? 0, demo: district.data?.demo ?? false },
    { enabled: inside !== null, staleTime: 30_000 },
  );

  // Held keys for walking; E enters the plot underfoot; Escape closes what's open.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      const state = useWorld.getState();
      // M opens and closes the map (outside a plot); while it's open it has the keyboard.
      if (e.code === "KeyM" && !e.repeat && state.inside === null) {
        state.setMapOpen(!state.mapOpen);
        return;
      }
      if (state.mapOpen) {
        if (e.code === "Escape") state.setMapOpen(false);
        return;
      }
      // Build mode: the hotbar keys, rotate, material, place, undo, done.
      if (state.buildPlot !== null || state.buildSub !== null) {
        const tool = TOOLS.find((t) => e.code === (t.key === "X" ? "KeyX" : `Digit${t.key}`));
        if (tool) return state.setTool(tool.id);
        if (e.code === "BracketRight" || e.code === "PageUp")
          return state.setBuildUp(state.buildUp + 1);
        if (e.code === "BracketLeft" || e.code === "PageDown")
          return state.setBuildUp(state.buildUp - 1);
        if (e.code === "KeyR" && !e.repeat) return state.rotateTool();
        if (e.code === "KeyT" && !e.repeat) return state.nextMaterial();
        if ((e.code === "KeyF" || e.code === "Enter") && !e.repeat) return placeHere();
        if (e.code === "KeyZ" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          return state.undoBuild();
        }
        if ((e.code === "KeyB" || e.code === "Escape") && !e.repeat) return finishBuild();
        if (e.code === "KeyE") return; // no entering the plot mid-build
      } else if (e.code === "KeyB" && !e.repeat && state.inside === null && state.here !== null) {
        return state.startBuild(state.here);
      } else if (
        e.code === "KeyB" &&
        !e.repeat &&
        state.inside !== null &&
        state.subplot !== null
      ) {
        // Inside one's own plot, on a subplot: build on it.
        return state.startSubBuild(state.subplot);
      }
      live.keys.add(e.code);
      // E: step inside the plot underfoot.
      if (e.code === "KeyE" && !e.repeat && state.inside === null) goInside();
      if (e.code === "Escape") {
        if (state.inside !== null) leavePlot();
        else select(null);
      }
    };
    const up = (e: KeyboardEvent) => live.keys.delete(e.code);
    const clear = () => live.keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, [select, goInside, leavePlot]);

  const plots = district.data?.plots;
  // Which plots are the visitor's own (only those can be built on).
  useEffect(() => {
    useWorld
      .getState()
      .setOwned(
        new Set(wallet ? (plots ?? []).filter((p) => p.owner === wallet).map((p) => p.number) : []),
      );
  }, [plots, wallet]);
  const ownsHere = useWorld((s) => s.here !== null && s.owned.has(s.here));
  const buildingOn = plots?.find((p) => p.number === buildPlot) ?? null;
  const owner = !!buildingOn && !!wallet && buildingOn.owner === wallet;
  const land = useMemo(() => (plots ? landOf(plots) : null), [plots]);
  // The block being built on: the plot build mode started on, and every plot merged with it.
  const area = useMemo(
    () => (land && buildingOn ? areaOf(land, buildingOn) : null),
    [land, buildingOn],
  );
  const areaRef = useRef(area);
  useEffect(() => {
    areaRef.current = area;
  }, [area]);

  // Building: save the owner's changes a moment after they stop (practice builds aren't saved).
  // Each plot of the block keeps its own pieces, so only the plots that changed are saved.
  const saveBuild = api.world.saveBuild.useMutation();
  const [save, setSave] = useState<SaveState>("saved");
  const ownsBuild = useRef(false);
  useEffect(() => {
    ownsBuild.current = owner;
  }, [owner]);
  useEffect(() => {
    if (!area || !owner) return;
    const numbers = area.plots.map((p) => p.number);
    const saved = new Map<number, Piece[] | undefined>(
      numbers.map((n) => [n, useWorld.getState().builds[n]]),
    );
    setSave("saved");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      const builds = useWorld.getState().builds;
      const changed = numbers.filter((n) => builds[n] !== saved.get(n));
      if (changed.length === 0) return setSave("saved");
      Promise.all(
        changed.map((n) => {
          const pieces = builds[n] ?? [];
          return saveBuild.mutateAsync({ plot: n, pieces }).then(() => saved.set(n, pieces));
        }),
      )
        .then(() => {
          setSave("saved");
          void savedBuilds.refetch();
        })
        .catch(() => setSave("error"));
    };
    const stop = useWorld.subscribe((now, before) => {
      if (now.builds === before.builds) return;
      if (!numbers.some((n) => now.builds[n] !== before.builds[n])) return;
      setSave("saving");
      clearTimeout(timer);
      timer = setTimeout(flush, 700);
    });
    return () => {
      stop();
      // Leaving build mode: save anything still waiting.
      if (timer) {
        clearTimeout(timer);
        flush();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saveBuild and refetch are stable
  }, [area, owner]);

  /** Place the piece in hand where it's aimed (or clear the cell, with the delete tool). */
  function placeHere() {
    const state = useWorld.getState();
    // Where the piece in hand goes, worked out now (the preview's may be a frame old, from
    // before a change of tool).
    const aim = (a: Area) =>
      targetFor(
        a,
        live.player,
        live.orbit.yaw,
        state.tool === "delete" ? "floor" : state.tool,
        state.turn,
        state.material,
        state.buildUp,
      );
    if (state.buildSub !== null) {
      // On a subplot: the whole block it's merged into, the paths between included.
      const a = subplotBlockArea(blockOf(state.subBlocks, state.buildSub));
      const target = aim(a);
      if (!target) return;
      const pieces = blockPieces(a, state.subBuilds);
      if (state.tool === "delete") {
        if (!cellUsed(pieces, target)) return;
        state.editSub(splitBlock(a, clearCell(pieces, target)));
        sound.remove();
      } else if (canPlace(a, pieces, target)) {
        state.editSub(splitBlock(a, [...pieces, target]));
        sound.place();
      }
      return;
    }
    const a = areaRef.current;
    if (state.buildPlot === null || !a) return;
    const target = aim(a);
    if (!target) return;
    const pieces = areaPieces(a, state.builds);
    if (state.tool === "delete") {
      if (!cellUsed(pieces, target)) return;
      state.editBuild(splitPieces(a, clearCell(pieces, target)));
      sound.remove();
    } else if (canPlace(a, pieces, target)) {
      state.editBuild(splitPieces(a, [...pieces, target]));
      sound.place();
    }
  }
  /** Leave build mode: an owner's build stays (it's saved); practice is put back. */
  function finishBuild() {
    useWorld.getState().stopBuild(ownsBuild.current);
  }

  // Building on a subplot: what's built on the plot's subplots, and saving the owner's changes.
  const subplotBuilds = api.world.subplotBuilds.useQuery(
    { plot: inside ?? 0 },
    { enabled: inside !== null, staleTime: 30_000 },
  );
  useEffect(() => {
    if (subplotBuilds.data && inside !== null) useWorld.getState().setSubBuilds(subplotBuilds.data);
  }, [subplotBuilds.data, inside]);
  // The plot's subplots grouped into blocks: side-by-side ones with the same holder merge (the
  // owner holds the ones they keep; a tenant the ones they lease), as plots do outside.
  useEffect(() => {
    const list = subplots.data;
    const holders = Array.from({ length: 16 }, (_, i) => {
      const s = list?.[i];
      return s?.state === "leased" ? `tenant:${s.tenant?.wallet ?? i}` : "owner";
    });
    const leased = new Set(holders.flatMap((h, i) => (h === "owner" ? [] : [i])));
    useWorld.getState().setSubBlocks(subplotBlocks(holders), leased);
  }, [subplots.data]);
  const saveSubplotBuild = api.world.saveSubplotBuild.useMutation();
  useEffect(() => {
    if (buildSub === null || inside === null) return;
    const plot = inside;
    const members = blockOf(useWorld.getState().subBlocks, buildSub);
    const saved = new Map(members.map((m) => [m, useWorld.getState().subBuilds[m]]));
    setSave("saved");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      const now = useWorld.getState().subBuilds;
      const changed = members.filter((m) => now[m] !== saved.get(m));
      if (changed.length === 0) return setSave("saved");
      Promise.all(
        changed.map((index) => {
          const pieces = now[index] ?? [];
          return saveSubplotBuild
            .mutateAsync({ plot, index, pieces })
            .then(() => saved.set(index, pieces));
        }),
      )
        .then(() => {
          setSave("saved");
          void subplotBuilds.refetch();
        })
        .catch(() => setSave("error"));
    };
    const stop = useWorld.subscribe((now, before) => {
      if (!members.some((m) => now.subBuilds[m] !== before.subBuilds[m])) return;
      setSave("saving");
      clearTimeout(timer);
      timer = setTimeout(flush, 700);
    });
    return () => {
      stop();
      if (timer) {
        clearTimeout(timer);
        flush();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the mutation and refetch are stable
  }, [buildSub, inside]);

  // In build mode, a click on the world (not a drag to look round) places the piece.
  useEffect(() => {
    if (buildPlot === null && buildSub === null) return;
    let from: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      from = e.target instanceof HTMLCanvasElement ? { x: e.clientX, y: e.clientY } : null;
    };
    const up = (e: PointerEvent) => {
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) placeHere();
      from = null;
    };
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
    };
  }, [buildPlot, buildSub]);

  const selectedPlot = useMemo(
    () => plots?.find((plot) => plot.number === selected) ?? null,
    [plots, selected],
  );

  // The breadcrumb follows the last plot stood on, so it stays put while crossing a road.
  const lastPlot = useRef<number | null>(null);
  if (here !== null) lastPlot.current = here;
  const where = plots?.find((p) => p.number === (inside ?? here ?? lastPlot.current)) ?? null;
  const insidePlot = inside !== null ? where : null;
  const standingOn = subplot !== null ? subplots.data?.[subplot] : undefined;

  // The walk grid for routes by street (built once per district).
  const nav = useMemo(() => (plots && land ? navOf(land, boundsOf(plots)) : null), [plots, land]);

  // Walk to a plot by street, the shortest way; or travel there at once.
  const walkTo = (plot: NonNullable<typeof plots>[number]) => {
    if (nav) walk(routeTo(nav, { ...live.player }, spotOn(plot)));
    select(null);
    useWorld.getState().setMapOpen(false);
  };
  const travelTo = (plot: NonNullable<typeof plots>[number]) => {
    live.teleport = spotOn(plot);
    select(null);
    useWorld.getState().setMapOpen(false);
  };
  const place = where
    ? `${placesOf(where.gridX, where.gridY).city.name} · ${placesOf(where.gridX, where.gridY).local.name}`
    : "Tharsis County";

  const goTo = (number: number) => {
    const plot = plots?.find((p) => p.number === number);
    if (!plot) return;
    select(plot.number);
    live.teleport = spotOn(plot);
  };

  return (
    <main className="fixed inset-0 overflow-hidden bg-[#1a0f0c] text-white">
      {/* Wait to know who's visiting, so the visit starts on their own plot. */}
      {plots && (me.isFetched || me.isError) && (
        <WorldScene
          plots={plots}
          subplots={subplots.data}
          me={wallet}
          preview={district.data?.demo ?? false}
          light={light}
          onReady={() => setReady(true)}
        />
      )}

      {district.data && (
        <div className="pointer-events-none absolute inset-0 z-[40] p-3 sm:p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-3">
              {insidePlot ? (
                <InsidePanel plot={insidePlot} subplots={subplots.data} />
              ) : (
                <BrandCard demo={district.data.demo} />
              )}
              <SocialStatus />
              {touch && !insidePlot && (
                <Minimap plots={district.data.plots} me={wallet} place={place} />
              )}
            </div>
            <div className="flex flex-col items-center gap-2">
              <LocationBar plot={where} inside={!!insidePlot} subplot={subplot} />
              <Notice />
              <FollowRequests />
            </div>
            {insidePlot ? (
              <div />
            ) : (
              <Toolbar district={district.data} signedIn={!!wallet} onGoTo={goTo} />
            )}
          </div>

          {insidePlot && standingOn && buildSub === null && (
            <div className="absolute right-3 bottom-3 sm:right-4 sm:bottom-4">
              <SubplotCard
                subplot={standingOn}
                plotRef={insidePlot?.ref}
                signedIn={!!wallet}
                onBuild={
                  insidePlot &&
                  wallet &&
                  insidePlot.owner === wallet &&
                  buildSub === null &&
                  standingOn.state !== "leased"
                    ? () => useWorld.getState().startSubBuild(standingOn.index)
                    : undefined
                }
              />
            </div>
          )}

          {insidePlot && buildSub !== null && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 sm:bottom-4">
              <BuildBar
                plotRef={(() => {
                  const block = blockOf(subBlocks, buildSub);
                  return block.length > 1
                    ? `Subplot ${buildSub + 1} + ${block.length - 1} merged · ${insidePlot.ref}`
                    : `Subplot ${buildSub + 1} · ${insidePlot.ref}`;
                })()}
                count={
                  blockPieces(subplotBlockArea(blockOf(subBlocks, buildSub)), subBuilds).length
                }
                limit={MAX_PIECES * blockOf(subBlocks, buildSub).length}
                owner
                save={save}
                onDone={finishBuild}
              />
            </div>
          )}

          {buildingOn && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 sm:bottom-4">
              <BuildBar
                plotRef={
                  area && area.plots.length > 1
                    ? `${buildingOn.ref} + ${area.plots.length - 1} merged`
                    : buildingOn.ref
                }
                count={area ? areaPieces(area, builds).length : 0}
                limit={MAX_PIECES * (area?.plots.length ?? 1)}
                owner={owner}
                save={save}
                onDone={finishBuild}
              />
            </div>
          )}

          {visitorOpen && !buildingOn && (
            <div className="absolute right-3 bottom-3 sm:right-4 sm:bottom-4">
              <VisitorCard />
            </div>
          )}

          {!insidePlot && !buildingOn && !visitorOpen && selectedPlot && (
            <div className="absolute right-3 bottom-3 sm:right-4 sm:bottom-4">
              <PlotCard plot={selectedPlot} me={wallet} onWalk={walkTo} onTravel={travelTo} />
            </div>
          )}

          <div className="absolute bottom-3 left-3 sm:bottom-4 sm:left-4">
            {touch ? (
              <Joystick />
            ) : (
              !insidePlot && <Minimap plots={district.data.plots} me={wallet} place={place} />
            )}
          </div>

          {!touch && !buildingOn && !visitorOpen && !(insidePlot ? standingOn : selectedPlot) && (
            <Panel className="absolute right-4 bottom-4 hidden items-center gap-2 px-3 py-2 text-xs text-white/70 md:flex">
              <Keyboard className="size-4" />
              <Keys k="WASD" /> move <Keys k="Shift" /> run <Keys k="Space" /> jump{" "}
              {insidePlot ? (
                <>
                  <Keys k="Esc" /> leave the plot
                </>
              ) : (
                <>
                  <Keys k="E" /> enter{" "}
                  {ownsHere && (
                    <>
                      <Keys k="B" /> build{" "}
                    </>
                  )}
                  <Keys k="M" /> map
                </>
              )}
            </Panel>
          )}
        </div>
      )}

      {mapOpen && plots && !insidePlot && (
        <WorldMap plots={plots} me={wallet} onWalk={walkTo} onTravel={travelTo} />
      )}

      {/* A short fade over each jump between the city and a plot */}
      <div
        key={moves}
        className={`pointer-events-none absolute inset-0 z-50 bg-black ${moves ? "animate-[fade-out_700ms_ease-out_forwards]" : "opacity-0"}`}
      />

      <Loading
        done={ready}
        error={district.error ? "The district couldn't be loaded. Try again in a moment." : null}
      />
    </main>
  );
}

function Keys({ k }: { k: string }) {
  return (
    <kbd className="rounded-md border border-white/20 bg-white/8 px-1.5 py-0.5 font-mono text-[11px] text-white">
      {k}
    </kbd>
  );
}

/** Covers the screen until the world has loaded, then fades away. */
function Loading({ done, error }: { done: boolean; error: string | null }) {
  return (
    <div
      className={`absolute inset-0 z-50 grid place-items-center bg-[radial-gradient(circle_at_50%_40%,#5a2a1c,#120806_70%)] transition-opacity duration-700 ${
        done && !error ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div className="text-center">
        <div className="mx-auto mb-5 size-14 animate-spin rounded-full border-2 border-white/15 border-t-[#4dff2a]" />
        <p className="font-display text-4xl tracking-wide uppercase">Actionverse</p>
        <p className="mt-1 text-sm text-white/60">{error ?? "Landing on the district…"}</p>
      </div>
    </div>
  );
}

/** The light for the chosen time, refreshed every minute while it follows the visitor's clock. */
function useLiveLight() {
  const timeMode = useWorld((s) => s.timeMode);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (timeMode !== "live") return;
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, [timeMode]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- tick re-reads the clock
  return useMemo(() => lightAt(hourOf(timeMode)), [timeMode, tick]);
}

/** Touch screens get the stick; mice and keyboards get the minimap there instead. */
function useIsTouch() {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    setTouch(mq.matches);
    const on = () => setTouch(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return touch;
}
