"use client";

import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { CELL_B, subplotBlockArea } from "../build";
import {
  PLAQUE_Z,
  SUB_COLUMNS,
  SUB_COUNT,
  SUB_HALF,
  SUB_PITCH,
  SUB_TOP_Y,
  subplotCentre,
  subplotRef,
} from "../interior";
import { type Plot, shortWallet } from "../layout";
import { placesOf } from "../regions";
import { useWorld } from "../store";
import { leaseText, SUBPLOT_STYLE, type Subplot } from "../subplot-style";
import { SubplotBuilds } from "./build";
import { isPathCell, SubplotWalls } from "./plot-walls";
import { accentOf, PLOT_STATE } from "./signs";
import { OUTLINE, OUTLINE_W, shade, tileBorder, toonGradient } from "./toon";

/**
 * Inside a plot: its 16 subplots as large squares standing on the open ground, each coloured by
 * whether the owner keeps it, offers it for lease, or has leased it. Where the visitor arrives, a
 * plaque in the floor says which plot this is and who holds it.
 */
export function PlotInterior({
  plot,
  subplots,
  me,
}: {
  plot: Plot;
  subplots: Subplot[] | undefined;
  me: string | null;
}) {
  const accent = accentOf(plot);
  // Subplots merged with a neighbour (same holder, side by side) lose their border.
  const subBlocks = useWorld((s) => s.subBlocks);
  const merged = useMemo(() => new Set(subBlocks.filter((b) => b.length > 1).flat()), [subBlocks]);
  return (
    <group>
      <Plaque plot={plot} me={me} accent={accent} />
      {Array.from({ length: SUB_COUNT }, (_, index) => (
        <SubplotTile
          key={index}
          index={index}
          plotRef={plot.ref}
          subplot={subplots?.[index]}
          merged={merged.has(index)}
        />
      ))}
      <MergedPaths subplots={subplots} />
      <SubplotWalls baseY={0} />
      <SubplotBuilds />
      <pointLight position={[0, 14, 0]} intensity={40} distance={60} color="#ffe2c4" />
    </group>
  );
}

const PLAQUE_W = 9;
const PLAQUE_D = 5.6;

/**
 * The plot's details painted on the floor at the entry: its state, code, place, and owner. Part
 * of the floor (not floating HTML), so the character walks over it rather than under it.
 */
function Plaque({ plot, me, accent }: { plot: Plot; me: string | null; accent: string }) {
  const texture = useMemo(() => {
    const W = 1440;
    const H = Math.round((W * PLAQUE_D) / PLAQUE_W);
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    const mine = !!me && plot.owner === me;
    const places = placesOf(plot.gridX, plot.gridY);
    const pad = 80;

    // No backing: the details are painted straight onto the floor, with a soft shadow to read.
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;

    // State badge
    const badge = mine ? "YOUR PLOT" : PLOT_STATE[plot.state].toUpperCase();
    ctx.font = "700 40px system-ui, sans-serif";
    const bw = ctx.measureText(badge).width + 56;
    ctx.fillStyle = mine ? "#4dff2a" : accent;
    ctx.beginPath();
    ctx.roundRect(pad, 76, bw, 64, 32);
    ctx.fill();
    ctx.fillStyle = "#0b0b0b";
    ctx.textBaseline = "middle";
    ctx.fillText(badge, pad + 28, 110);

    // Code and place
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "alphabetic";
    ctx.font = "900 190px system-ui, sans-serif";
    ctx.fillText(plot.ref, pad - 6, 340);
    const refWidth = ctx.measureText(plot.ref).width;
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.font = "700 64px ui-monospace, Menlo, monospace";
    ctx.fillText(plot.code, pad + refWidth + 30, 336);
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.font = "500 46px system-ui, sans-serif";
    ctx.fillText(`${places.local.name} · ${places.city.name} · ${places.district.name}`, pad, 420);

    // Owner
    const boxY = 480;
    if (plot.owner) {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(pad + 130, boxY + 130, 80, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0b0b0b";
      ctx.font = "700 60px ui-monospace, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(plot.owner.slice(1, 3), pad + 130, boxY + 134);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "#ffffff";
      ctx.font = "600 72px ui-monospace, Menlo, monospace";
      ctx.fillText(shortWallet(plot.owner), pad + 260, boxY + 120);
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.font = "500 44px system-ui, sans-serif";
      ctx.fillText(
        `Holds ${plot.ownerPlots} ${plot.ownerPlots === 1 ? "plot" : "plots"}`,
        pad + 262,
        boxY + 190,
      );
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.font = "500 50px system-ui, sans-serif";
      ctx.fillText(
        plot.state === "unclaimed"
          ? "Nobody holds this plot yet."
          : "The owner couldn't be read yet.",
        pad + 50,
        boxY + 145,
      );
    }
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [plot, me, accent]);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <group position={[0, 0.02, PLAQUE_Z]}>
      <mesh position-y={0.01} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[PLAQUE_W, PLAQUE_D]} />
        <meshStandardMaterial
          map={texture}
          transparent
          depthWrite={false}
          roughness={0.7}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
    </group>
  );
}

/** The painted top of a subplot: its number, its grid reference and what it is. */
function useTopTexture(
  index: number,
  plotRef: string,
  subplot: Subplot | undefined,
  merged: boolean,
) {
  const texture = useMemo(() => {
    const style = SUBPLOT_STYLE[subplot?.state ?? "kept"];
    const S = 512;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = S;
    const ctx = canvas.getContext("2d")!;
    // Flat, bright colour with a lighter top-left, like a cartoon tile.
    ctx.fillStyle = style.colour;
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = shade(style.colour, 0.22);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(S * 0.62, 0);
    ctx.lineTo(0, S * 0.62);
    ctx.closePath();
    ctx.fill();
    if (!merged) tileBorder(ctx, S, shade(style.colour, -0.45));

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = style.ink;
    ctx.font = "900 190px system-ui, sans-serif";
    ctx.lineJoin = "round";
    ctx.lineWidth = 14;
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.strokeText(String(index + 1), S / 2, S * 0.42);
    ctx.fillText(String(index + 1), S / 2, S * 0.42);
    // The label, shrunk to fit.
    let size = 46;
    const label = style.label.toUpperCase();
    do ctx.font = `800 ${size--}px system-ui, sans-serif`;
    while (ctx.measureText(label).width > S * 0.78 && size > 16);
    ctx.fillText(label, S / 2, S * 0.68);
    ctx.font = "700 36px ui-monospace, Menlo, monospace";
    ctx.globalAlpha = 0.7;
    ctx.fillText(subplotRef(plotRef, index), S / 2, S * 0.82);
    ctx.globalAlpha = 1;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [index, plotRef, subplot?.state, merged]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function SubplotTile({
  index,
  plotRef,
  subplot,
  merged,
}: {
  index: number;
  plotRef: string;
  subplot: Subplot | undefined;
  merged: boolean;
}) {
  const texture = useTopTexture(index, plotRef, subplot, merged);
  const style = SUBPLOT_STYLE[subplot?.state ?? "kept"];
  const { x, z } = subplotCentre(index);
  const height = SUB_TOP_Y;
  const side = SUB_HALF * 2;

  const tag = subplot && (subplot.state === "leased" || subplot.state === "listed");
  return (
    <group position={[x, 0, z]}>
      <group>
        {/* A flat slab in the subplot's colour, like the plots outside */}
        <mesh position-y={height / 2} receiveShadow>
          <boxGeometry args={[side, height, side]} />
          <meshToonMaterial color={shade(style.colour, -0.3)} gradientMap={toonGradient()} />
        </mesh>
        <mesh position-y={height + 0.012} rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[side, side]} />
          <meshToonMaterial
            map={texture}
            gradientMap={toonGradient()}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
        {tag && (
          <Html
            position={[0, height + 2.4, 0]}
            center
            zIndexRange={[15, 0]}
            style={{ pointerEvents: "none" }}
          >
            <span
              className="rounded-full border-2 border-black/70 px-2.5 py-0.5 text-xs font-extrabold whitespace-nowrap shadow-lg"
              style={{ background: style.colour, color: style.ink }}
            >
              {subplot.state === "leased"
                ? (subplot.tenant?.name ?? shortWallet(subplot.tenant?.wallet ?? "G…"))
                : subplot.state === "listed"
                  ? leaseText(subplot)
                  : style.label}
            </span>
          </Html>
        )}
      </group>
    </group>
  );
}

/**
 * The path between subplots merged into one block, filled in level with them in their colour,
 * so the block reads as one piece of land (as merged plots do outside). All in one call.
 */
function MergedPaths({ subplots }: { subplots: Subplot[] | undefined }) {
  const subBlocks = useWorld((s) => s.subBlocks);
  const cells = useMemo(() => {
    const out: { x: number; z: number; colour: string }[] = [];
    for (const members of subBlocks) {
      if (members.length < 2) continue;
      const area = subplotBlockArea(members);
      const span = SUB_COLUMNS * SUB_PITCH;
      for (let gi = 0; gi < span; gi++)
        for (let gj = 0; gj < span; gj++) {
          if (!isPathCell(gi, gj) || !area.on(gi, gj)) continue;
          const c = area.corner(gi, gj);
          const home = area.home(gi, gj);
          out.push({
            x: c.x + CELL_B / 2,
            z: c.z + CELL_B / 2,
            colour: SUBPLOT_STYLE[subplots?.[home]?.state ?? "kept"].colour,
          });
        }
    }
    return out;
  }, [subBlocks, subplots]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    const colour = new THREE.Color();
    cells.forEach((c, i) => {
      dummy.position.set(c.x, SUB_TOP_Y / 2, c.z);
      // A hair wider than the path, so it meets the subplots on either side without a seam.
      dummy.scale.set(CELL_B + 0.02, SUB_TOP_Y, CELL_B + 0.02);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, colour.set(c.colour));
    });
    mesh.count = cells.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [cells]);
  if (cells.length === 0) return null;
  return (
    <instancedMesh
      key={cells.length}
      ref={ref}
      args={[undefined, undefined, cells.length]}
      receiveShadow
      frustumCulled={false}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshToonMaterial gradientMap={toonGradient()} />
    </instancedMesh>
  );
}
