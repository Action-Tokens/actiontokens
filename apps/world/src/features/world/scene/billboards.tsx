"use client";

import { useTexture } from "@react-three/drei";
import { Suspense, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { HALF, type Land, PAVE, type Plot, picturesOf, toWorld } from "../layout";
import { ROOF_ATLAS, roofCellOf } from "../roofs";

/** How high a picture's bottom edge stands, and the largest a picture gets (metres). */
const RAISE = 2.7;
const MAX_W = 2.4;
const MAX_H = 1.8;
/** A land-map picture is square. */
const SQUARE = 1.7;
const POST = 0.045;

const dummy = new THREE.Object3D();

type Board = {
  plot: Plot;
  x: number;
  z: number;
  turn: number;
  /** The plot's old land-map picture (a cell of the roof atlas), or else its first facade. */
  roof: number | null;
  url: string | null;
};

/**
 * Billboards, kept clean and cheap: a thin stand and a picture, beside each plot that has one.
 * All the stands draw in one go, and all the land-map pictures in one go (they share the roof
 * atlas); only the rare uploaded facade is drawn on its own. Nothing moves, so nothing is
 * recomputed per frame.
 */
export function Billboards({ land, preview }: { land: Land<Plot>; preview: boolean }) {
  const boards = useMemo(() => {
    const cell = new Map(land.plots.map((p) => [`${p.gridX},${p.gridY}`, p]));
    const sides = [
      { dx: 0, dz: -1, turn: 0 }, // north, facing south
      { dx: -1, dz: 0, turn: Math.PI / 2 }, // west, facing east
      { dx: 1, dz: 0, turn: -Math.PI / 2 }, // east, facing west
      { dx: 0, dz: 1, turn: Math.PI }, // south, facing north
    ];
    return land.plots.flatMap((plot): Board[] => {
      const roof = roofCellOf(plot, preview);
      const url = roof === null ? (picturesOf(plot)[0] ?? null) : null;
      if (roof === null && !url) return [];
      // On the pavement, on the first side not merged into a neighbour.
      const side =
        sides.find((s) => {
          const next = cell.get(`${plot.gridX + s.dx},${plot.gridY + s.dz}`);
          return !next || !land.joined(plot, next);
        }) ?? sides[0]!;
      const c = toWorld(plot.gridX, plot.gridY);
      const edge = HALF + PAVE * 0.5;
      return [
        { plot, x: c.x + side.dx * edge, z: c.z + side.dz * edge, turn: side.turn, roof, url },
      ];
    });
  }, [land, preview]);

  const roofs = useMemo(() => boards.filter((b) => b.roof !== null), [boards]);
  const facades = useMemo(() => boards.filter((b) => b.url), [boards]);

  return (
    <group>
      <Stands boards={boards} />
      {roofs.length > 0 && (
        <Suspense fallback={null}>
          <RoofPictures boards={roofs} />
        </Suspense>
      )}
      {facades.map((b) => (
        <Suspense key={b.plot.number} fallback={null}>
          <FacadePicture board={b} />
        </Suspense>
      ))}
    </group>
  );
}

/**
 * Every stand: a thin dark post up to the picture's bottom edge, holding it from below, so it
 * never crosses the picture from the front or the back.
 */
function Stands({ boards }: { boards: Board[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const post = useMemo(() => new THREE.BoxGeometry(POST, 1, POST), []);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const height = RAISE + 0.02;
    boards.forEach((b, i) => {
      dummy.position.set(b.x, height / 2, b.z);
      dummy.rotation.set(0, b.turn, 0);
      dummy.scale.set(1, height, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [boards]);
  return (
    <instancedMesh ref={ref} args={[post, undefined, boards.length]}>
      <meshBasicMaterial color="#2b2422" />
    </instancedMesh>
  );
}

/** Every land-map picture at once: one plane per board, each reading its cell of the atlas. */
function RoofPictures({ boards }: { boards: Board[] }) {
  const atlas = useTexture(ROOF_ATLAS.url);
  const ref = useRef<THREE.InstancedMesh>(null);

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(SQUARE, SQUARE);
    const offsets = new Float32Array(boards.length * 2);
    // A hair inside each cell, so a neighbour's edge never bleeds in from afar.
    const inset = 1.5 / ROOF_ATLAS.cell;
    boards.forEach((b, i) => {
      const cell = b.roof!;
      offsets[i * 2] = ((cell % ROOF_ATLAS.columns) + inset) / ROOF_ATLAS.columns;
      offsets[i * 2 + 1] =
        1 - (Math.floor(cell / ROOF_ATLAS.columns) + 1 - inset) / ROOF_ATLAS.rows;
    });
    g.setAttribute("cellOffset", new THREE.InstancedBufferAttribute(offsets, 2));
    return g;
  }, [boards]);

  const material = useMemo(() => {
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.anisotropy = 4;
    const m = new THREE.MeshBasicMaterial({
      map: atlas,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const scale = [
      (1 - 3 / ROOF_ATLAS.cell) / ROOF_ATLAS.columns,
      (1 - 3 / ROOF_ATLAS.cell) / ROOF_ATLAS.rows,
    ];
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 cellOffset;")
        .replace(
          "#include <uv_vertex>",
          `#include <uv_vertex>\nvMapUv = cellOffset + vMapUv * vec2(${scale[0]!.toFixed(6)}, ${scale[1]!.toFixed(6)});`,
        );
    };
    return m;
  }, [atlas]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    boards.forEach((b, i) => {
      dummy.position.set(b.x, RAISE + SQUARE / 2, b.z);
      dummy.rotation.set(0, b.turn, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [boards, geometry]);

  return <instancedMesh ref={ref} args={[geometry, material, boards.length]} />;
}

/** One uploaded picture, at its own shape (never stretched), on its stand. */
function FacadePicture({ board }: { board: Board }) {
  const texture = useTexture(board.url!);
  const size = useMemo(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    const image = texture.image as { width: number; height: number } | undefined;
    const aspect = image ? image.width / image.height : 1;
    return aspect >= MAX_W / MAX_H
      ? { w: MAX_W, h: MAX_W / aspect }
      : { w: MAX_H * aspect, h: MAX_H };
  }, [texture]);
  return (
    <mesh position={[board.x, RAISE + size.h / 2, board.z]} rotation-y={board.turn}>
      <planeGeometry args={[size.w, size.h]} />
      <meshBasicMaterial map={texture} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}
