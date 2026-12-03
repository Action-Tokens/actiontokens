"use client";

import { useGLTF, useTexture } from "@react-three/drei";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { type Bounds, noise, walkLimit } from "../layout";

const dummy = new THREE.Object3D();

/** Mars around the settlement: red sand rising into dunes, rocks and boulders. */
export function Surroundings({ bounds }: { bounds: Bounds }) {
  return (
    <group>
      <Ground bounds={bounds} />
      <Rocks bounds={bounds} />
    </group>
  );
}

const SAND = ["/env/red_sand/diff.jpg", "/env/red_sand/nor.jpg", "/env/red_sand/rough.jpg"];

/**
 * The sand: flat where people walk, rising into soft dunes and hills beyond, so the horizon has
 * shape. Heights are fixed, so the land is the same on every visit.
 */
function Ground({ bounds }: { bounds: Bounds }) {
  const [diff, nor, rough] = useTexture(SAND);
  const limit = useMemo(() => walkLimit(bounds), [bounds]);
  const cx = (limit.minX + limit.maxX) / 2;
  const cz = (limit.minZ + limit.maxZ) / 2;
  const size = 700;

  useMemo(() => {
    for (const t of [diff, nor, rough]) {
      t!.wrapS = t!.wrapT = THREE.RepeatWrapping;
      t!.repeat.set(size / 6, size / 6);
      t!.anisotropy = 8;
    }
    diff!.colorSpace = THREE.SRGBColorSpace;
  }, [diff, nor, rough]);

  const geometry = useMemo(() => {
    // Fine enough for the dunes' gentle curves; the walkable middle is flat anyway.
    const g = new THREE.PlaneGeometry(size, size, 140, 140);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position!;
    const halfW = (limit.maxX - limit.minX) / 2;
    const halfD = (limit.maxZ - limit.minZ) / 2;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      // 0 inside the walkable area, easing up to 1 some way beyond it.
      const out = Math.max(Math.abs(x) - halfW, Math.abs(z) - halfD, 0);
      const rise = Math.min(1, out / 40) ** 2;
      const dunes =
        Math.sin(x * 0.045 + Math.sin(z * 0.02) * 2) * 3 +
        Math.sin(z * 0.06 + x * 0.01) * 2 +
        Math.sin((x + z) * 0.013) * 9;
      pos.setY(i, rise * (dunes + 7 + out * 0.12));
    }
    g.computeVertexNormals();
    return g;
  }, [limit]);

  return (
    <mesh geometry={geometry} position={[cx, -0.02, cz]} receiveShadow>
      <meshStandardMaterial
        map={diff}
        normalMap={nor}
        roughnessMap={rough}
        color="#e8a07c"
        roughness={1}
        normalScale={new THREE.Vector2(0.8, 0.8)}
      />
    </mesh>
  );
}

type RockKind = { url: string; node: string; scale: [number, number]; count: number; far: boolean };
/**
 * The rocks use the models' lighter levels of detail (LOD2 ≈ 2,500 triangles, LOD3 ≈ 1,250):
 * from the walkway they look the same, and hundreds of them cost little. The far ones are the
 * lightest, scaled up.
 */
const ROCKS: RockKind[] = [
  {
    url: "/env/moon_rock_01/moon_rock_01.gltf",
    node: "moon_rock_01_LOD2",
    scale: [4, 14],
    count: 90,
    far: false,
  },
  {
    url: "/env/moon_rock_03/moon_rock_03.gltf",
    node: "moon_rock_03_LOD0",
    scale: [6, 22],
    count: 30,
    far: false,
  },
  {
    url: "/env/moon_rock_01/moon_rock_01.gltf",
    node: "moon_rock_01_LOD3",
    scale: [8, 20],
    count: 34,
    far: true,
  },
];

/** Rocks scattered on the sand around the district (never on the plots or the roads). */
function Rocks({ bounds }: { bounds: Bounds }) {
  return (
    <group>
      {ROCKS.map((kind, i) => (
        <RockSet key={kind.node} kind={kind} bounds={bounds} seed={i * 1000} />
      ))}
    </group>
  );
}

function RockSet({ kind, bounds, seed }: { kind: RockKind; bounds: Bounds; seed: number }) {
  const { nodes } = useGLTF(kind.url);
  const source = nodes[kind.node] as THREE.Mesh;
  const ref = useRef<THREE.InstancedMesh>(null);

  // The moon rocks are grey: tint them to Mars rust.
  const material = useMemo(() => {
    const m = (source.material as THREE.MeshStandardMaterial).clone();
    m.color = new THREE.Color("#c9805e");
    return m;
  }, [source]);

  const spots = useMemo(() => {
    const limit = walkLimit(bounds);
    const out: { x: number; z: number; s: number; r: number }[] = [];
    const span = kind.far ? 70 : 24;
    for (let i = 0; out.length < kind.count && i < 6000; i++) {
      const x = limit.minX - span + noise(seed + i * 3 + 1) * (limit.maxX - limit.minX + span * 2);
      const z = limit.minZ - span + noise(seed + i * 3 + 2) * (limit.maxZ - limit.minZ + span * 2);
      // Clear of the settlement and its ring road.
      const inDistrict =
        x > bounds.minX - 9 && x < bounds.maxX + 9 && z > bounds.minZ - 9 && z < bounds.maxZ + 9;
      const insideWalk = x > limit.minX && x < limit.maxX && z > limit.minZ && z < limit.maxZ;
      if (inDistrict || (kind.far && insideWalk)) continue;
      const [lo, hi] = kind.scale;
      out.push({
        x,
        z,
        s: lo + noise(seed + i * 5) ** 2 * (hi - lo),
        r: noise(seed + i * 7) * Math.PI * 2,
      });
    }
    return out;
  }, [bounds, kind, seed]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    spots.forEach((spot, i) => {
      dummy.position.set(spot.x, -0.05 * spot.s, spot.z);
      dummy.rotation.set(0, spot.r, 0);
      dummy.scale.setScalar(spot.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [spots]);

  return <instancedMesh ref={ref} args={[source.geometry, material, spots.length]} receiveShadow />;
}

for (const url of new Set(ROCKS.map((kind) => kind.url))) useGLTF.preload(url);
