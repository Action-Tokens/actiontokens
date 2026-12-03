"use client";

import { PerformanceMonitor, Stars } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { HALF, landOf, toWorld, type Plot } from "../layout";
import { type Subplot, SUBPLOT_STYLE } from "../subplot-style";
import { interiorTerrain, settlementTerrain } from "../terrain";
import { live, RECENT_PLOT, useWorld } from "../store";
import type { Light } from "../time";
import { EnterPrompt } from "./signs";
import { District } from "./district";
import { PlotInterior } from "./interior";
import { Roads } from "./roads";
import { RouteLine } from "./route";
import { Billboards } from "./billboards";
import { Builds } from "./build";
import { Others } from "./others";
import { PlotWalls } from "./plot-walls";
import { CameraRig, Player } from "./player";
import { SkyDome } from "./sky";
import { Weather } from "./weather";
import { Surroundings } from "./surroundings";

/** The 3D world: Mars' sky and light for the hour, the plots, the land and the player. */
export function WorldScene({
  plots,
  subplots,
  me,
  preview,
  light,
  onReady,
}: {
  plots: Plot[];
  /** The subplots of the plot the player is inside. */
  subplots: Subplot[] | undefined;
  me: string | null;
  /** The plots are made-up preview data. */
  preview: boolean;
  light: Light;
  onReady: () => void;
}) {
  const select = useWorld((s) => s.select);
  const inside = useWorld((s) => s.inside);
  const insidePlot = plots.find((p) => p.number === inside) ?? null;
  const land = useMemo(() => landOf(plots), [plots]);
  // Sharp on screens that keep up; fewer pixels (and softer shadows) on ones that struggle.
  const [quality, setQuality] = useState<"high" | "low">("high");
  // The subplots arrive after the arena does; the floor reads the latest without being rebuilt.
  const subplotsNow = useRef(subplots);
  useEffect(() => {
    subplotsNow.current = subplots;
  }, [subplots]);

  // Outside, the settlement; inside a plot, its arena. The player walks whichever it is.
  const terrain = useMemo(() => {
    const store = useWorld.getState;
    return insidePlot
      ? interiorTerrain(insidePlot.number, {
          current: () => store().subplot,
          onSubplot: (index) => store().setSubplot(index),
          subBlocks: () => store().subBlocks,
          subBuilds: () => store().subBuilds,
        })
      : settlementTerrain(plots, {
          current: () => store().here,
          onPlot: (number) => store().setHere(number),
          builds: () => store().builds,
          start: () => {
            // The visitor's own plot: the one they last went into, else their first.
            if (!me) return null;
            const mine = plots.filter((p) => p.owner === me);
            if (mine.length === 0) return null;
            let recent: number | null = null;
            try {
              recent = Number(window.localStorage.getItem(RECENT_PLOT)) || null;
            } catch {
              recent = null;
            }
            return (
              mine.find((p) => p.number === recent) ??
              mine.reduce((a, b) => (b.number < a.number ? b : a))
            );
          },
          returnTo: () => {
            const back = live.returnTo;
            live.returnTo = null;
            return back;
          },
        });
  }, [plots, insidePlot, me]);

  return (
    <Canvas
      shadows
      dpr={quality === "high" ? [1, 1.5] : 1}
      camera={{ fov: 50, near: 0.3, far: 1200, position: [0, 6, 20] }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        // Neutral tone mapping keeps the cartoon colours true (filmic mapping pushed them orange
        // and grey).
        gl.toneMapping = THREE.NeutralToneMapping;
        gl.toneMappingExposure = 1;
      }}
      onPointerMissed={(e) => {
        // A plain click on empty ground closes the plot card; a drag to look around doesn't.
        if (e.type === "click") select(null);
      }}
    >
      <PerformanceMonitor
        onDecline={() => setQuality("low")}
        onIncline={() => setQuality("high")}
      />
      <fog attach="fog" args={[light.horizon, 90, 420]} />
      <SkyDome horizon={light.horizon} zenith={light.zenith} />
      <Weather haze={light.horizon} far={420} />
      {light.daylight < 0.3 && (
        <Stars radius={500} depth={80} count={3000} factor={5} fade speed={0.3} />
      )}

      <hemisphereLight args={[light.skyLight, "#7a4a36", 1.15 - light.daylight * 0.25]} />
      <NightLight daylight={light.daylight} />
      <SunLight key={quality} light={light} shadowSize={quality === "high" ? 2048 : 1024} />

      <Suspense fallback={null}>
        <Surroundings key={terrain.key} bounds={terrain.bounds} />
        <Player terrain={terrain} />
        {insidePlot && <PlotInterior plot={insidePlot} subplots={subplots} me={me} />}
        <Others />
        <Ready onReady={onReady} />
      </Suspense>
      <RouteLine />
      {!insidePlot && (
        <>
          <Roads land={land} />
          <District land={land} me={me} />
          <Billboards land={land} preview={preview} />
          <Builds land={land} />
          <PlotWalls land={land} />
          <Selection plots={plots} />
          <EnterPrompt plots={plots} />
        </>
      )}
      <CameraRig />
      {process.env.NODE_ENV !== "production" && <PerfProbe />}
    </Canvas>
  );
}

/** Mounted once the models and textures above it have loaded. */
function Ready({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    onReady();
  });
  return null;
}

/** The sun (or the moons at night), with a shadow box that follows the player. */
function SunLight({ light, shadowSize }: { light: Light; shadowSize: number }) {
  const ref = useRef<THREE.DirectionalLight>(null);
  const dir = useMemo(() => new THREE.Vector3(...light.sun).normalize(), [light.sun]);
  const strength = light.daylight === 0 ? 1.4 : 1.1 + light.daylight * 2;

  useFrame(() => {
    const sun = ref.current;
    if (!sun) return;
    const { x, z } = live.player;
    sun.position.set(x + dir.x * 50, Math.max(dir.y, 0.2) * 50, z + dir.z * 50);
    // A dust storm hides the sun.
    sun.intensity = strength * (1 - 0.6 * live.storm);
    sun.target.position.set(x, 0, z);
    sun.target.updateMatrixWorld();
  });

  return (
    <directionalLight
      ref={ref}
      castShadow
      color={light.sunColour}
      intensity={strength}
      shadow-mapSize={[shadowSize, shadowSize]}
      shadow-bias={-0.0003}
      shadow-normalBias={0.04}
      shadow-camera-left={-30}
      shadow-camera-right={30}
      shadow-camera-top={30}
      shadow-camera-bottom={-30}
      shadow-camera-near={1}
      shadow-camera-far={150}
    />
  );
}

/**
 * After dark, a warm light that walks with the player, as if under the street lamps, so the
 * plots and streets round them stay readable. Off by day.
 */
function NightLight({ daylight }: { daylight: number }) {
  const ref = useRef<THREE.PointLight>(null);
  const dark = Math.max(0, 1 - daylight * 2.5);
  useFrame(() => {
    if (!ref.current) return;
    ref.current.position.set(live.player.x, 7, live.player.z + 2);
  });
  if (dark === 0) return null;
  return <pointLight ref={ref} color="#ffcf94" intensity={90 * dark} distance={34} decay={1.6} />;
}

/** A beam over the plot picked on the map or the minimap, so it's easy to find. */
function Selection({ plots }: { plots: Plot[] }) {
  const selected = useWorld((s) => s.selected);
  const beam = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const m = beam.current?.material as THREE.MeshBasicMaterial | undefined;
    if (m) m.opacity = 0.35 + Math.sin(clock.elapsedTime * 3) * 0.15;
  });
  const plot = plots.find((p) => p.number === selected);
  if (!plot) return null;
  const { x, z } = toWorld(plot.gridX, plot.gridY);
  return (
    <group position={[x, 0, z]}>
      <mesh ref={beam} position-y={10} rotation-y={Math.PI / 4}>
        {/* Four sides turned 45°: a square beam over the square plot */}
        <cylinderGeometry args={[HALF * 0.7, HALF * 1.3, 20, 4, 1, true]} />
        <meshBasicMaterial
          color="#4dff2a"
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/**
 * In development, what the GPU is asked to do each frame (draw calls, triangles, textures) and
 * the frame rate, on `window.__perf`, for checking performance from the console.
 */
function PerfProbe() {
  const frames = useRef({ n: 0, since: performance.now() });
  useFrame(({ gl }) => {
    const f = frames.current;
    f.n++;
    const now = performance.now();
    if (now - f.since < 1000) return;
    (window as unknown as { __perf: unknown }).__perf = {
      fps: Math.round((f.n * 1000) / (now - f.since)),
      calls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      textures: gl.info.memory.textures,
      geometries: gl.info.memory.geometries,
      dpr: gl.getPixelRatio(),
    };
    f.n = 0;
    f.since = now;
  });
  return null;
}
