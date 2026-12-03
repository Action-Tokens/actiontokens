"use client";

import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import {
  type Area,
  areaOf,
  areaPieces,
  canPlace,
  CELL_B,
  cellUsed,
  cornerOf,
  DIRS,
  DOOR_H,
  DOOR_W,
  FLOOR_T,
  LEVEL_H,
  levelY,
  type Placed,
  placedOf,
  blockOf,
  blockPieces,
  subplotBlockArea,
  targetFor,
  WALL_T,
} from "../build";
import { type Land, LOT_TOP_Y, type Plot } from "../layout";
import { live, useWorld } from "../store";
import { buildKit } from "./build-shapes";

type Kit = ReturnType<typeof buildKit>;
type Shape = keyof Kit["shapes"];
type V3 = [number, number, number];

/** One drawn part of a piece: a shared shape, a material (by name), and where it goes. */
type Part = { shape: Shape; material: string; position: V3; rotation?: V3; scale?: V3 | number };

/** A material from the kit by name: "structure:1", "roof:0", "leaves:2", "trunk", … */
function materialOf(kit: Kit, name: string): THREE.Material {
  const [key, index] = name.split(":");
  const entry = kit[key as keyof Kit] as THREE.Material | THREE.Material[];
  return Array.isArray(entry) ? (entry[Number(index)] ?? entry[0]!) : entry;
}

/**
 * The parts of one piece whose cell starts at world corner (x0, z0): walls split round doors and
 * windows, stairs as steps, a pitched roof, and the props' pieces.
 */
function partsOf(g: Placed, x0: number, z0: number, onFloor: boolean, base = LOT_TOP_Y): Part[] {
  const cx = x0 + CELL_B / 2;
  const cz = z0 + CELL_B / 2;
  const y0 = levelY(g.l, base);
  const propY = y0 + (onFloor ? FLOOR_T : 0);
  const body = `structure:${g.m}`;

  switch (g.t) {
    case "floor":
      return [
        {
          shape: "box",
          material: body,
          position: [cx, y0 + FLOOR_T / 2, cz],
          scale: [CELL_B, FLOOR_T, CELL_B],
        },
      ];

    case "wall":
    case "door":
    case "window": {
      const d = DIRS[g.r]!;
      const along = d.x === 0;
      const ex = d.x > 0 ? x0 + CELL_B : x0;
      const ez = d.z > 0 ? z0 + CELL_B : z0;
      const part = (
        a: number,
        b: number,
        y: number,
        h: number,
        material = body,
        t = WALL_T,
      ): Part => {
        // A wall running north–south stops short of the corners, against the east–west walls
        // there, so two walls never overlap at a corner (overlapping faces flicker).
        if (!along) {
          a = Math.max(a, WALL_T / 2);
          b = Math.min(b, CELL_B - WALL_T / 2);
        }
        return {
          shape: "box",
          material,
          position: along ? [x0 + (a + b) / 2, y + h / 2, ez] : [ex, y + h / 2, z0 + (a + b) / 2],
          scale: along ? [b - a, h, t] : [t, h, b - a],
        };
      };
      const full = CELL_B;
      if (g.t === "wall") return [part(0, full, y0, LEVEL_H)];
      if (g.t === "door") {
        const side = (full - DOOR_W) / 2;
        return [
          part(0, side, y0, LEVEL_H),
          part(full - side, full, y0, LEVEL_H),
          part(side, full - side, y0 + DOOR_H, LEVEL_H - DOOR_H),
          part(side - 0.06, side, y0, DOOR_H, "trim", WALL_T + 0.04),
          part(full - side, full - side + 0.06, y0, DOOR_H, "trim", WALL_T + 0.04),
        ];
      }
      const side = 0.55;
      const sill = 1.2;
      const top = 2.7;
      return [
        part(0, full, y0, sill),
        part(0, full, y0 + top, LEVEL_H - top),
        part(0, side, y0 + sill, top - sill),
        part(full - side, full, y0 + sill, top - sill),
        part(side - 0.05, full - side + 0.05, y0 + sill - 0.06, 0.08, "trim", WALL_T + 0.12),
        part(side, full - side, y0 + sill, top - sill, "glass", 0.04),
      ];
    }

    case "stairs": {
      const d = DIRS[g.r]!;
      const steps = 8;
      const rise = (LEVEL_H + FLOOR_T) / steps;
      const depth = CELL_B / steps;
      return Array.from({ length: steps }, (_, k): Part => {
        const h = rise * (k + 1);
        const along = -CELL_B / 2 + depth * (k + 0.5);
        return {
          shape: "box",
          material: body,
          position: [cx + d.x * along, y0 + h / 2, cz + d.z * along],
          scale: d.x === 0 ? [CELL_B, h, depth] : [depth, h, CELL_B],
        };
      });
    }

    case "roof":
      return [
        {
          shape: "roof",
          material: `roof:${g.m}`,
          // A hair above the walls' tops, so the roof's underside never fights them.
          position: [cx, y0 + LEVEL_H + 0.015, cz],
          rotation: [0, g.r % 2 ? Math.PI / 2 : 0, 0],
        },
      ];

    case "crate":
      return [{ shape: "box", material: "crate", position: [cx, propY + 0.75, cz], scale: 1.5 }];

    case "tree":
      return grow(treeParts(g, cx, cz, propY), propY, PROP_GROW);
    case "lamp":
      return grow(lampParts(g, cx, cz, propY), propY, PROP_GROW);
    case "plant":
      return grow(plantParts(cx, cz, propY), propY, 1.2);
  }
}

/** Props are drawn at this size, to stand right next to the character. */
const PROP_GROW = 1.35;

/** Parts made `k` times bigger, growing up from `y0` (their foot stays on the ground). */
function grow(parts: Part[], y0: number, k: number): Part[] {
  return parts.map((part) => ({
    ...part,
    position: [part.position[0], y0 + (part.position[1] - y0) * k, part.position[2]],
    scale:
      typeof part.scale === "number"
        ? part.scale * k
        : part.scale
          ? [part.scale[0] * k, part.scale[1] * k, part.scale[2] * k]
          : k,
  }));
}

function treeParts(g: Placed, cx: number, cz: number, propY: number): Part[] {
  const turn = g.r * 1.3;
  const at = (x: number, z: number): [number, number] => [
    cx + x * Math.cos(turn) + z * Math.sin(turn),
    cz - x * Math.sin(turn) + z * Math.cos(turn),
  ];
  const blobs: [number, number, number, number, number][] = [
    [0, 2.35, 0, 1.05, 0],
    [0.5, 2.05, 0.2, 0.7, 1],
    [-0.45, 2.15, -0.25, 0.75, 2],
    [0.05, 2.95, -0.05, 0.7, 0],
  ];
  return [
    { shape: "trunk", material: "trunk", position: [cx, propY + 0.95, cz] },
    ...blobs.map(([x, y, z, r, c]): Part => {
      const [px, pz] = at(x, z);
      return {
        shape: "blob",
        material: `leaves:${c}`,
        position: [px, propY + y, pz],
        scale: r,
      };
    }),
  ];
}

function lampParts(g: Placed, cx: number, cz: number, propY: number): Part[] {
  // The arm and shade reach out the way the lamp faces.
  const d = DIRS[g.r]!;
  return [
    { shape: "post", material: "post", position: [cx, propY + 1.5, cz] },
    {
      shape: "arm",
      material: "post",
      position: [cx + d.x * 0.32, propY + 2.95, cz + d.z * 0.32],
      rotation: [0, d.x === 0 ? Math.PI / 2 : 0, 0],
    },
    {
      shape: "head",
      material: "post",
      position: [cx + d.x * 0.62, propY + 2.86, cz + d.z * 0.62],
    },
    {
      shape: "bulb",
      material: "bulb",
      position: [cx + d.x * 0.62, propY + 2.74, cz + d.z * 0.62],
    },
  ];
}

function plantParts(cx: number, cz: number, propY: number): Part[] {
  return [
    { shape: "pot", material: "pot", position: [cx, propY + 0.25, cz] },
    { shape: "bush", material: "bush", position: [cx, propY + 0.78, cz] },
    ...(
      [
        [0.22, 1.05, 0.1],
        [-0.2, 0.98, 0.18],
        [0.05, 1.12, -0.22],
        [-0.12, 1.18, -0.05],
      ] as V3[]
    ).map(([x, y, z]): Part => ({
      shape: "flower",
      material: "flower",
      position: [cx + x, propY + y, cz + z],
    })),
  ];
}

const dummy = new THREE.Object3D();
const place = (part: Part) => {
  dummy.position.set(...part.position);
  dummy.rotation.set(...(part.rotation ?? [0, 0, 0]));
  if (typeof part.scale === "number") dummy.scale.setScalar(part.scale);
  else dummy.scale.set(...(part.scale ?? [1, 1, 1]));
  dummy.updateMatrix();
  return dummy.matrix;
};

/**
 * Everything built in the settlement, drawn in a few calls however much there is: every part
 * with the same shape and material is one instanced mesh. And the preview of the piece in hand.
 */
export function Builds({ land }: { land: Land<Plot> }) {
  const builds = useWorld((s) => s.builds);
  const plots = useMemo(() => new Map(land.plots.map((p) => [p.number, p])), [land]);
  // One build area per block, shared by its plots.
  const areas = useMemo(() => {
    const byEstate = new Map<number, Area>();
    return (plot: Plot) => {
      const e = land.estate[land.indexOf(plot)]!;
      let area = byEstate.get(e);
      if (!area) byEstate.set(e, (area = areaOf(land, plot)));
      return area;
    };
  }, [land]);

  // Every part of every piece, grouped by shape and material.
  const groups = useMemo(() => {
    const out = new Map<string, Part[]>();
    const add = (parts: Part[]) => {
      for (const part of parts) {
        const key = `${part.shape}|${part.material}`;
        const list = out.get(key);
        if (list) list.push(part);
        else out.set(key, [part]);
      }
    };
    for (const [number, pieces] of Object.entries(builds)) {
      const plot = plots.get(Number(number));
      if (!plot || pieces.length === 0) continue;
      const area = areas(plot);
      const corner = cornerOf(plot);
      const floors = new Set(
        pieces.filter((p) => p.t === "floor").map((p) => `${p.i},${p.j},${p.l}`),
      );
      for (const p of pieces) {
        const g = placedOf(plot, p);
        // Only what's on the owner's land (a block can shrink when a plot changes hands).
        if (!area.on(g.gi, g.gj)) continue;
        add(
          partsOf(
            g,
            corner.x + p.i * CELL_B,
            corner.z + p.j * CELL_B,
            floors.has(`${p.i},${p.j},${p.l}`),
          ),
        );
      }
    }
    return [...out.entries()];
  }, [builds, plots, areas]);

  return (
    <group>
      {groups.map(([key, parts]) => (
        <PartSet key={key} id={key} parts={parts} />
      ))}
      <Ghost
        target={() => {
          const { buildPlot, builds: now } = useWorld.getState();
          const plot = buildPlot === null ? undefined : plots.get(buildPlot);
          if (!plot) return null;
          const area = areas(plot);
          return { area, pieces: areaPieces(area, now) };
        }}
      />
    </group>
  );
}

/**
 * Inside a plot: what the owner has built on its subplots (each standing on its subplot's top),
 * drawn the same way, and the preview while building on one.
 */
export function SubplotBuilds() {
  const subBuilds = useWorld((s) => s.subBuilds);
  const subBlocks = useWorld((s) => s.subBlocks);
  const groups = useMemo(() => {
    const out = new Map<string, Part[]>();
    for (const members of subBlocks) {
      const area = subplotBlockArea(members);
      const pieces = blockPieces(area, subBuilds);
      const floors = new Set(
        pieces.filter((g) => g.t === "floor").map((g) => `${g.gi},${g.gj},${g.l}`),
      );
      for (const g of pieces) {
        const c = area.corner(g.gi, g.gj);
        for (const part of partsOf(g, c.x, c.z, floors.has(`${g.gi},${g.gj},${g.l}`), area.baseY)) {
          const key = `${part.shape}|${part.material}`;
          const list = out.get(key);
          if (list) list.push(part);
          else out.set(key, [part]);
        }
      }
    }
    return [...out.entries()];
  }, [subBuilds, subBlocks]);
  return (
    <group>
      {groups.map(([key, parts]) => (
        <PartSet key={key} id={key} parts={parts} />
      ))}
      <Ghost
        target={() => {
          const { buildSub, subBuilds: now, subBlocks: blocks } = useWorld.getState();
          if (buildSub === null) return null;
          const area = subplotBlockArea(blockOf(blocks, buildSub));
          return { area, pieces: blockPieces(area, now) };
        }}
      />
    </group>
  );
}

/** All the parts of one shape and material, as one instanced mesh. */
function PartSet({ id, parts }: { id: string; parts: Part[] }) {
  const kit = buildKit();
  const [shape, material] = id.split("|") as [Shape, string];
  const ref = useRef<THREE.InstancedMesh>(null);
  // Room for growth, so placing a piece doesn't rebuild the mesh.
  const capacity = Math.max(16, 2 ** Math.ceil(Math.log2(parts.length + 1)));
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    parts.forEach((part, i) => mesh.setMatrixAt(i, place(part)));
    mesh.count = parts.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [parts]);
  const see = material === "glass" || material === "bulb";
  return (
    <instancedMesh
      key={capacity}
      ref={ref}
      args={[kit.shapes[shape], materialOf(kit, material), capacity]}
      castShadow={!see}
      receiveShadow={!see}
      frustumCulled={false}
    />
  );
}

const ghostOk = new THREE.MeshBasicMaterial({
  color: "#4dff2a",
  transparent: true,
  opacity: 0.45,
  depthWrite: false,
});
const ghostBad = new THREE.MeshBasicMaterial({
  color: "#ff4d4d",
  transparent: true,
  opacity: 0.45,
  depthWrite: false,
});

/**
 * In build mode, where the piece in hand would go, worked out every frame from where the player
 * stands and looks; the preview re-renders only when that changes.
 */
function Ghost({ target: where }: { target: () => { area: Area; pieces: Placed[] } | null }) {
  const [shown, setShown] = useState<{ piece: Placed; ok: boolean; area: Area } | null>(null);
  const last = useRef("");
  useFrame(() => {
    const { tool, turn, material, buildUp } = useWorld.getState();
    const now = where();
    let next: { piece: Placed; ok: boolean; area: Area } | null = null;
    if (now) {
      const { area, pieces } = now;
      const target = targetFor(
        area,
        live.player,
        live.orbit.yaw,
        tool === "delete" ? "floor" : tool,
        turn,
        material,
        buildUp,
      );
      if (target) {
        next = {
          piece: target,
          ok: tool === "delete" ? cellUsed(pieces, target) : canPlace(area, pieces, target),
          area,
        };
      }
    }
    // Two previews may be mounted (city and plot inside); only the one with a target writes.
    if (now) live.buildTarget = next?.piece ?? null;
    const id = next ? `${JSON.stringify(next.piece)}${next.ok}${tool}` : "";
    if (id !== last.current) {
      last.current = id;
      setShown(next);
    }
  });
  const tool = useWorld((s) => s.tool);
  if (!shown) return null;
  const kit = buildKit();
  const c = shown.area.corner(shown.piece.gi, shown.piece.gj);
  const ghost = shown.ok ? ghostOk : ghostBad;
  if (tool === "delete") {
    // A red box over the cell (and level) the delete tool will clear.
    return shown.ok ? (
      <mesh
        geometry={kit.shapes.box}
        material={ghostBad}
        position={[
          c.x + CELL_B / 2,
          levelY(shown.piece.l, shown.area.baseY) + LEVEL_H / 2,
          c.z + CELL_B / 2,
        ]}
        scale={[CELL_B + 0.1, LEVEL_H + 0.1, CELL_B + 0.1]}
      />
    ) : null;
  }
  return (
    <group>
      {partsOf(shown.piece, c.x, c.z, false, shown.area.baseY).map((part, i) => (
        <mesh
          key={i}
          geometry={kit.shapes[part.shape]}
          material={ghost}
          position={part.position}
          rotation={part.rotation ?? [0, 0, 0]}
          scale={part.scale ?? 1}
        />
      ))}
    </group>
  );
}
