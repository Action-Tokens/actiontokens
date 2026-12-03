"use client";

import type { ThreeEvent } from "@react-three/fiber";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import {
  HALF,
  type Land,
  LIFT_HERE,
  LIFT_HOVER,
  type Link,
  linkRect,
  LOT_TOP_Y,
  type Plot,
  toWorld,
} from "../layout";
import { useWorld } from "../store";
import { buildAtlas, groundColour } from "./atlas";
import { shade, toonGradient } from "./toon";

/** A thin seam between a block's plots, so each plot still reads as its own square. */
const TILE = HALF * 0.975;
const BODY_H = LOT_TOP_Y;
const dummy = new THREE.Object3D();

/**
 * Every plot as a flat square slab just above its pavement, its top painted from one shared atlas
 * (code, grid reference, owner colour). Neighbouring plots of one owner are joined by filled-in
 * ground (links) into one block. The block underfoot rises; the one under the pointer lifts a
 * little. Cel-shaded, like the rest of the world.
 */
export function District({ land, me }: { land: Land<Plot>; me: string | null }) {
  const plots = land.plots;
  const links = land.links;
  const ownerColours = useWorld((s) => s.ownerColours);
  const highlightMine = useWorld((s) => s.highlightMine);
  const body = useRef<THREE.InstancedMesh>(null);
  const top = useRef<THREE.InstancedMesh>(null);
  const linkBody = useRef<THREE.InstancedMesh>(null);
  const linkTop = useRef<THREE.InstancedMesh>(null);
  /** Each block's lift, eased toward its target every frame. */
  const lifts = useRef(new Float32Array(land.estateCount));
  const index = useMemo(() => new Map(plots.map((p, i) => [p.number, i])), [plots]);
  const builtFor = useRef<{ builds: unknown; estates: Set<number> }>({
    builds: null,
    estates: new Set(),
  });
  const moving = useMemo(() => new Set<number>(), []);
  const mine = highlightMine ? me : null;

  // Plots merged into a block draw edge to edge with its ground, with no seam or border.
  const merged = useMemo(() => {
    const size = new Map<number, number>();
    for (const e of land.estate) size.set(e, (size.get(e) ?? 0) + 1);
    return new Set(
      plots.filter((_, i) => (size.get(land.estate[i]!) ?? 0) > 1).map((p) => p.number),
    );
  }, [land, plots]);
  const atlas = useMemo(
    () => buildAtlas(plots, ownerColours, mine, merged),
    [plots, ownerColours, mine, merged],
  );
  useEffect(() => () => atlas.dispose(), [atlas]);

  const linkTopGeometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const topGeometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(TILE * 2, TILE * 2);
    g.rotateX(-Math.PI / 2);
    g.setAttribute("atlasOffset", new THREE.InstancedBufferAttribute(atlas.offsets, 2));
    return g;
  }, [atlas]);

  // A toon material that reads each tile's own cell of the atlas.
  const topMaterial = useMemo(() => {
    // Drawn just in front of the slab's own top, so the two never fight over the same pixels.
    const m = new THREE.MeshToonMaterial({
      map: atlas.texture,
      gradientMap: toonGradient(),
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.atlasScale = { value: atlas.scale };
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute vec2 atlasOffset;\nuniform float atlasScale;",
        )
        .replace(
          "#include <uv_vertex>",
          "#include <uv_vertex>\nvMapUv = atlasOffset + vMapUv * atlasScale;",
        );
    };
    return m;
  }, [atlas]);

  /** A link's ground, flush with its plots' tiles. */
  const linkBox = (link: Link) => {
    const r = linkRect(link, HALF);
    return {
      x: (r.minX + r.maxX) / 2,
      z: (r.minZ + r.maxZ) / 2,
      w: r.maxX - r.minX,
      d: r.maxZ - r.minZ,
    };
  };

  const placePlot = (i: number, lift: number) => {
    const plot = plots[i]!;
    const { x, z } = toWorld(plot.gridX, plot.gridY);
    dummy.rotation.set(0, 0, 0);
    // A merged plot fills its whole square, meeting its block's ground with no seam.
    const full = merged.has(plot.number) ? HALF / TILE : 1;
    dummy.scale.set(full, 1, full);
    dummy.position.set(x, BODY_H / 2 + lift, z);
    dummy.updateMatrix();
    body.current!.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, BODY_H + 0.012 + lift, z);
    dummy.updateMatrix();
    top.current!.setMatrixAt(i, dummy.matrix);
  };

  const placeLink = (j: number, lift: number) => {
    const b = linkBox(links[j]!);
    dummy.rotation.set(0, 0, 0);
    dummy.position.set(b.x, BODY_H / 2 + lift, b.z);
    dummy.scale.set(b.w, BODY_H, b.d);
    dummy.updateMatrix();
    linkBody.current!.setMatrixAt(j, dummy.matrix);
    dummy.position.set(b.x, BODY_H + 0.012 + lift, b.z);
    dummy.scale.set(b.w, 1, b.d);
    dummy.updateMatrix();
    linkTop.current!.setMatrixAt(j, dummy.matrix);
  };

  const meshes = () =>
    [body, top, linkBody, linkTop].map((r) => r.current).filter(Boolean) as THREE.InstancedMesh[];

  useLayoutEffect(() => {
    if (!body.current || !top.current) return;
    lifts.current = new Float32Array(land.estateCount);
    plots.forEach((plot, i) => {
      placePlot(i, 0);
      body.current!.setColorAt(
        i,
        new THREE.Color(shade(groundColour(plot, ownerColours, mine), -0.38)),
      );
    });
    if (linkBody.current && linkTop.current)
      links.forEach((link, j) => {
        placeLink(j, 0);
        const colour = groundColour(plots[link.plots[0]!]!, ownerColours, mine);
        linkBody.current!.setColorAt(j, new THREE.Color(shade(colour, -0.38)));
        linkTop.current!.setColorAt(j, new THREE.Color(colour));
      });
    for (const mesh of meshes()) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- place* read the same land
  }, [land, topGeometry, ownerColours, mine]);

  // Ease each block toward its lift; only blocks that are moving are rewritten.
  useFrame((_, dt) => {
    if (!body.current || !top.current) return;
    const { here, hovered } = useWorld.getState();
    const ease = 1 - Math.exp(-dt * 12);
    const { builds } = useWorld.getState();
    // A block with something built on it stays put (its builds stand on it); worked out again
    // only when the builds change.
    if (builtFor.current.builds !== builds) {
      builtFor.current = {
        builds,
        estates: new Set(
          Object.entries(builds)
            .filter(([, pieces]) => pieces.length > 0)
            .map(([n]) => land.estate[index.get(Number(n)) ?? -1]!),
        ),
      };
    }
    const built = builtFor.current.estates;
    const hereE = here === null ? -1 : (land.estate[index.get(here) ?? -1] ?? -1);
    const hoverE = hovered === null ? -1 : (land.estate[index.get(hovered) ?? -1] ?? -1);
    moving.clear();
    for (let e = 0; e < lifts.current.length; e++) {
      const target = built.has(e) ? 0 : e === hereE ? LIFT_HERE : e === hoverE ? LIFT_HOVER : 0;
      const now = lifts.current[e]!;
      if (Math.abs(now - target) < 0.001) continue;
      lifts.current[e] = Math.abs(target - now) < 0.002 ? target : now + (target - now) * ease;
      moving.add(e);
    }
    if (!moving.size) return;
    plots.forEach((_, i) => {
      const e = land.estate[i]!;
      if (moving.has(e)) placePlot(i, lifts.current[e]!);
    });
    links.forEach((link, j) => {
      const e = land.estate[link.plots[0]!]!;
      if (moving.has(e)) placeLink(j, lifts.current[e]!);
    });
    for (const mesh of meshes()) mesh.instanceMatrix.needsUpdate = true;
  });

  const hover = useWorld((s) => s.hover);
  const select = useWorld((s) => s.select);
  const plotOf = (e: ThreeEvent<PointerEvent | MouseEvent>, isLink: boolean) => {
    if (e.instanceId === undefined) return null;
    if (!isLink) return plots[e.instanceId] ?? null;
    const link = links[e.instanceId];
    return link ? (land.at(e.point.x, e.point.z) ?? plots[link.plots[0]!]!) : null;
  };
  const pick = (isLink: boolean) => ({
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      const plot = plotOf(e, isLink);
      if (plot && useWorld.getState().hovered !== plot.number) hover(plot.number);
      document.body.style.cursor = "pointer";
    },
    onPointerOut: () => {
      hover(null);
      document.body.style.cursor = "";
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      if (e.delta > 6) return; // a drag to look around isn't a click
      if (useWorld.getState().buildPlot !== null) return; // in build mode a click places a piece
      e.stopPropagation();
      const plot = plotOf(e, isLink);
      if (plot) select(plot.number);
    },
  });

  const toon = toonGradient();
  return (
    <group>
      <instancedMesh ref={body} args={[undefined, undefined, plots.length]} receiveShadow>
        <boxGeometry args={[TILE * 2, BODY_H, TILE * 2]} />
        <meshToonMaterial gradientMap={toon} />
      </instancedMesh>
      <instancedMesh
        ref={top}
        args={[topGeometry, topMaterial, plots.length]}
        receiveShadow
        {...pick(false)}
      />
      {links.length > 0 && (
        <>
          <instancedMesh ref={linkBody} args={[undefined, undefined, links.length]} receiveShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshToonMaterial gradientMap={toon} />
          </instancedMesh>
          <instancedMesh
            ref={linkTop}
            args={[undefined, undefined, links.length]}
            receiveShadow
            {...pick(true)}
          >
            <primitive object={linkTopGeometry} attach="geometry" />
            <meshToonMaterial
              gradientMap={toon}
              polygonOffset
              polygonOffsetFactor={-2}
              polygonOffsetUnits={-2}
            />
          </instancedMesh>
        </>
      )}
      <HereGlow plots={plots} />
    </group>
  );
}

/** A green frame that lights up round the plot the player stands on (the one E enters). */
function HereGlow({ plots }: { plots: Plot[] }) {
  const here = useWorld((s) => s.here);
  const ref = useRef<THREE.Mesh>(null);
  const plot = plots.find((p) => p.number === here);

  useFrame(({ clock }) => {
    const m = ref.current?.material as THREE.MeshBasicMaterial | undefined;
    if (m) m.opacity = 0.65 + Math.sin(clock.elapsedTime * 4) * 0.25;
  });

  if (!plot) return null;
  const { x, z } = toWorld(plot.gridX, plot.gridY);
  // A four-sided ring turned 45° is a square frame.
  return (
    <mesh ref={ref} position={[x, BODY_H + LIFT_HERE + 0.02, z]} rotation-x={-Math.PI / 2}>
      <ringGeometry args={[TILE * 0.86 * Math.SQRT2, TILE * Math.SQRT2, 4, 1, Math.PI / 4]} />
      <meshBasicMaterial color="#4dff2a" transparent toneMapped={false} />
    </mesh>
  );
}
