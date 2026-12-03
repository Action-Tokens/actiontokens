"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { type Area, areaOf, CELL_B, PITCH, PLOT_CELLS, subplotBlockArea } from "../build";
import { SUB_CELLS, SUB_COLUMNS, SUB_PITCH } from "../interior";
import { type Land, PAVE, PAVE_Y, type Plot } from "../layout";
import { useWorld } from "../store";
import { buildKit } from "./build-shapes";
import { toonGradient } from "./toon";

const THICK = 0.16;

const dummy = new THREE.Object3D();

type Block = {
  /** The block's cells on its build grid ("gi,gj"). */
  cells: Set<string>;
  corner: (gi: number, gj: number) => { x: number; z: number };
  /** Nothing built on it yet: it gets the low wall. */
  walled: boolean;
};

type Segment = { x: number; z: number; w: number; d: number };
type Spot = { x: number; z: number; y: number };

/**
 * The outline of blocks: a wall along every outside edge (`out` metres beyond the block's edge,
 * to the wall's middle) and a lamp at every outside corner. At a corner the east–west wall runs
 * right to the corner and the north–south one stops against it, so walls never overlap.
 */
function outline(blocks: Block[], out: number, baseY: number, high: number) {
  const segments: Segment[] = [];
  const lamps: Spot[] = [];
  for (const block of blocks) {
    const has = (i: number, j: number) => block.cells.has(`${i},${j}`);
    for (const key of block.cells) {
      const [gi, gj] = key.split(",").map(Number) as [number, number];
      const c = block.corner(gi, gj);
      for (const ox of [-1, 1] as const)
        for (const oz of [-1, 1] as const) {
          if (has(gi + ox, gj) || has(gi, gj + oz)) continue;
          lamps.push({
            x: c.x + CELL_B / 2 + ox * (CELL_B / 2 + out),
            z: c.z + CELL_B / 2 + oz * (CELL_B / 2 + out),
            y: block.walled ? baseY + high : baseY,
          });
        }
      if (!block.walled) continue;
      for (const [ox, oz] of [
        [0, -1],
        [0, 1],
        [-1, 0],
        [1, 0],
      ] as const) {
        if (has(gi + ox, gj + oz)) continue;
        const ax = oz === 0 ? 0 : 1;
        const az = 1 - ax;
        const reach = ax ? out + THICK / 2 : out - THICK / 2;
        const end = (dir: 1 | -1) =>
          has(gi + ax * dir, gj + az * dir)
            ? 0
            : has(gi + ax * dir + ox, gj + az * dir + oz)
              ? -reach
              : reach;
        const lo = end(-1);
        const hi = end(1);
        const length = CELL_B + lo + hi;
        const mid = (hi - lo) / 2;
        const cx = c.x + CELL_B / 2 + ox * (CELL_B / 2 + out) + ax * mid;
        const cz = c.z + CELL_B / 2 + oz * (CELL_B / 2 + out) + az * mid;
        segments.push(
          ax ? { x: cx, z: cz, w: length, d: THICK } : { x: cx, z: cz, w: THICK, d: length },
        );
      }
    }
  }
  return { segments, lamps };
}

/**
 * A low brick wall round each plot, or merged block, that nobody has built on yet, on the outer
 * edge of its pavement, with a small lamp on each outside corner: it marks the lot out. It runs
 * round the block's outside only (never between its own plots), and goes once something is
 * built there. All of it is drawn in a few calls.
 */
export function PlotWalls({ land }: { land: Land<Plot> }) {
  const builds = useWorld((s) => s.builds);
  const areas = useMemo(() => {
    const seen = new Set<number>();
    const out: Area[] = [];
    land.plots.forEach((plot, i) => {
      const e = land.estate[i]!;
      if (seen.has(e)) return;
      seen.add(e);
      out.push(areaOf(land, plot));
    });
    return out;
  }, [land]);
  const blocks = useMemo(
    () =>
      areas.map((area): Block => {
        const cells = new Set<string>();
        for (const p of area.plots)
          for (let gi = p.gridX * PITCH - 3; gi < p.gridX * PITCH + PLOT_CELLS + 3; gi++)
            for (let gj = p.gridY * PITCH - 3; gj < p.gridY * PITCH + PLOT_CELLS + 3; gj++)
              if (area.on(gi, gj)) cells.add(`${gi},${gj}`);
        return {
          cells,
          corner: area.corner,
          walled: !area.plots.some((p) => (builds[p.number]?.length ?? 0) > 0),
        };
      }),
    [areas, builds],
  );
  const high = 0.8;
  const { segments, lamps } = useMemo(
    () => outline(blocks, PAVE + 0.03 - THICK / 2, PAVE_Y, high),
    [blocks],
  );
  return <LowWalls segments={segments} lamps={lamps} baseY={PAVE_Y} high={high} />;
}

/**
 * Inside a plot, the same for its subplots: a low brick wall round each subplot, or block of
 * side-by-side subplots with one holder, with a lamp on each outside corner. It stays up once
 * something is built (it frames the block inside the plot).
 */
export function SubplotWalls({ baseY }: { baseY: number }) {
  const subBlocks = useWorld((s) => s.subBlocks);
  const blocks = useMemo(
    () =>
      subBlocks.map((members): Block => {
        const area = subplotBlockArea(members);
        const cells = new Set<string>();
        const span = SUB_COLUMNS * SUB_PITCH;
        for (let gi = 0; gi < span; gi++)
          for (let gj = 0; gj < span; gj++) if (area.on(gi, gj)) cells.add(`${gi},${gj}`);
        return {
          cells,
          corner: area.corner,
          // Subplots always keep their wall (it frames them inside the plot, built on or not).
          walled: true,
        };
      }),
    [subBlocks],
  );
  const high = 0.6;
  const { segments, lamps } = useMemo(
    () => outline(blocks, 0.05 + THICK / 2, baseY, high),
    [blocks, baseY],
  );
  return <LowWalls segments={segments} lamps={lamps} baseY={baseY} high={high} />;
}

/** Wall segments in brick and the corner lamps, each set in one instanced mesh. */
function LowWalls({
  segments,
  lamps,
  baseY,
  high,
}: {
  segments: Segment[];
  lamps: Spot[];
  baseY: number;
  high: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const capacity = Math.max(64, 2 ** Math.ceil(Math.log2(segments.length + 1)));
  // Brick, from the builders' kit, repeated so the bricks keep their shape on a long low wall.
  const brick = useMemo(() => {
    const map = buildKit().structure[1]!.map!.clone();
    map.repeat.set(1, high / CELL_B);
    map.needsUpdate = true;
    return new THREE.MeshToonMaterial({ map, gradientMap: toonGradient() });
  }, [high]);
  useEffect(() => () => brick.dispose(), [brick]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    segments.forEach((s, i) => {
      dummy.position.set(s.x, baseY + high / 2 - 0.05, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s.w, high + 0.1, s.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.count = segments.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [segments, baseY, high]);

  return (
    <group>
      <instancedMesh
        key={capacity}
        ref={ref}
        args={[undefined, undefined, capacity]}
        receiveShadow
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 1]} />
        <primitive object={brick} attach="material" />
      </instancedMesh>
      <CornerLamps lamps={lamps} />
    </group>
  );
}

/** A small lamp at each corner: a short dark post and a glowing cap, all in two calls. */
function CornerLamps({ lamps }: { lamps: Spot[] }) {
  const posts = useRef<THREE.InstancedMesh>(null);
  const caps = useRef<THREE.InstancedMesh>(null);
  const capacity = Math.max(64, 2 ** Math.ceil(Math.log2(lamps.length + 1)));
  useLayoutEffect(() => {
    if (!posts.current || !caps.current) return;
    lamps.forEach((l, i) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(l.x, l.y + 0.5, l.z);
      dummy.updateMatrix();
      posts.current!.setMatrixAt(i, dummy.matrix);
      dummy.position.set(l.x, l.y + 1.08, l.z);
      dummy.updateMatrix();
      caps.current!.setMatrixAt(i, dummy.matrix);
    });
    for (const m of [posts.current, caps.current]) {
      m.count = lamps.length;
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [lamps]);
  return (
    <group key={capacity}>
      <instancedMesh ref={posts} args={[undefined, undefined, capacity]} frustumCulled={false}>
        <cylinderGeometry args={[0.08, 0.1, 1, 8]} />
        <meshToonMaterial color="#2b2422" gradientMap={toonGradient()} />
      </instancedMesh>
      <instancedMesh ref={caps} args={[undefined, undefined, capacity]} frustumCulled={false}>
        <cylinderGeometry args={[0.11, 0.11, 0.18, 8]} />
        <meshBasicMaterial color="#ffd08a" toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

/** The cells of the subplots' shared grid that are path, not subplot (for drawing merged paths). */
export const isPathCell = (gi: number, gj: number) =>
  gi % SUB_PITCH >= SUB_CELLS || gj % SUB_PITCH >= SUB_CELLS;
