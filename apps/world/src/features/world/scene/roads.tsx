"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { HALF, type Land, linkRect, PAVE, PAVE_R, PAVE_Y, type Plot, toWorld } from "../layout";
import { type Region, regionsOf } from "../regions";
import { toonGradient } from "./toon";

const dummy = new THREE.Object3D();

/**
 * Round the plots: every plot (or merged block) stands on its own kerbed base on the open
 * ground, the ground between them is the way between lots, and city and district names hang
 * over their land (the corner lamps go with the plots' low walls).
 */
export function Roads({ land }: { land: Land<Plot> }) {
  const plots = land.plots;
  const regions = useMemo(() => regionsOf(plots, PAVE_R), [plots]);
  // Pavement under each plot, and under the ground merging a block's plots.
  const slabs = useMemo(
    () => [
      ...plots.map((p) => {
        const c = toWorld(p.gridX, p.gridY);
        return { x: c.x, z: c.z, w: PAVE_R * 2, d: PAVE_R * 2 };
      }),
      ...land.links.map((link) => {
        const r = linkRect(link, HALF - PAVE, PAVE_R);
        return {
          x: (r.minX + r.maxX) / 2,
          z: (r.minZ + r.maxZ) / 2,
          w: r.maxX - r.minX,
          d: r.maxZ - r.minZ,
        };
      }),
    ],
    [plots, land.links],
  );

  return (
    <group>
      <Pavements slabs={slabs} />
      <Labels regions={regions} />
    </group>
  );
}

/** The kerbed pavement round each lot, a step up from the street. */
function Pavements({ slabs }: { slabs: { x: number; z: number; w: number; d: number }[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    slabs.forEach((s, i) => {
      dummy.position.set(s.x, PAVE_Y / 2, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(s.w, PAVE_Y, s.d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [slabs]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, slabs.length]} receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshToonMaterial color="#e4cdb5" gradientMap={toonGradient()} />
    </instancedMesh>
  );
}

/** City and district names standing over their land, readable from across the map. */
function Labels({ regions }: { regions: Region[] }) {
  return (
    <group>
      {regions
        .filter((r) => r.level !== "local")
        .map((r) => (
          <Label key={r.id} region={r} />
        ))}
    </group>
  );
}

/** One name, painted once onto a sprite that always faces the camera. */
function Label({ region }: { region: Region }) {
  const district = region.level === "district";
  const { texture, aspect } = useMemo(() => {
    const text = region.name.toUpperCase();
    const font = `700 ${district ? 96 : 72}px ui-sans-serif, system-ui, sans-serif`;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.font = font;
    const pad = district ? 40 : 56;
    const spacing = district ? 18 : 8;
    const width = Math.ceil(ctx.measureText(text).width + text.length * spacing + pad * 2);
    const height = district ? 150 : 120;
    canvas.width = width;
    canvas.height = height;
    if (!district) {
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath();
      ctx.roundRect(2, 2, width - 4, height - 4, height / 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.font = font;
    ctx.letterSpacing = `${spacing}px`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 12;
    ctx.fillStyle = district ? "rgba(255,217,184,0.9)" : "#ffffff";
    ctx.fillText(text, width / 2 + spacing / 2, height / 2 + 4);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return { texture: t, aspect: width / height };
  }, [region.name, district]);
  useEffect(() => () => texture.dispose(), [texture]);
  const material = useRef<THREE.SpriteMaterial>(null);
  const y = district ? 24 : 11;
  // Names are for reading from afar: they fade out as the camera comes close, so they never
  // cover the view (the location bar says where you are).
  useFrame(({ camera }) => {
    if (!material.current) return;
    const d = Math.hypot(
      camera.position.x - region.x,
      camera.position.y - y,
      camera.position.z - region.z,
    );
    const [near, far] = district ? [45, 80] : [22, 40];
    material.current.opacity = Math.min(1, Math.max(0, (d - near) / (far - near)));
    material.current.visible = material.current.opacity > 0.01;
  });
  const h = district ? 4.2 : 2.2;
  return (
    <sprite position={[region.x, y, region.z]} scale={[h * aspect, h, 1]}>
      <spriteMaterial
        ref={material}
        map={texture}
        transparent
        depthWrite={false}
        fog={false}
        toneMapped={false}
      />
    </sprite>
  );
}
