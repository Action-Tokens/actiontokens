"use client";

import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import { presenceState } from "../presence";
import { live, useWorld } from "../store";
import { CHARACTER_SCALE } from "./player";

const MODEL = "/models/soldier.glb";
/** The Soldier faces −z; headings are the way it moves (0 = +z). */
const FACING = Math.PI;
/** A message shows over its sender's head this long. */
const BUBBLE_MS = 6000;

/**
 * The path the player has just walked (newest first): the people following them are drawn on
 * it, so on the player's own screen followers trail smoothly behind them at their pace, however
 * the follower's own device is doing (a background tab, a slow connection).
 */
const trail: { x: number; z: number; y: number }[] = [];
const TRAIL_MAX = 240;

/** The point `back` metres back along the trail, and the way it heads (towards the player). */
function behind(back: number) {
  let left = back;
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1]!;
    const b = trail[i]!;
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d >= left) {
      const t = left / d;
      return {
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        y: a.y + (b.y - a.y) * t,
        heading: Math.atan2(a.x - b.x, a.z - b.z),
      };
    }
    left -= d;
  }
  // The path is shorter than that (just arrived, or standing still): carry on straight back
  // from its end, the way the player faces.
  const end = trail[trail.length - 1] ?? live.player;
  const h =
    trail.length > 1
      ? Math.atan2(trail[trail.length - 2]!.x - end.x, trail[trail.length - 2]!.z - end.z)
      : live.player.heading;
  return {
    x: end.x - Math.sin(h) * left,
    z: end.z - Math.cos(h) * left,
    y: end.y,
    heading: h,
  };
}

/** Every other visitor in the same place: a character, their name, and what they last said. */
export function Others() {
  const others = useWorld((s) => s.others);
  // Record the player's path (a point every 15 cm moved).
  useFrame(() => {
    const p = live.player;
    const last = trail[0];
    if (last && Math.hypot(p.x - last.x, p.z - last.z) > 12) trail.length = 0; // a jump: start over
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) >= 0.15) {
      trail.unshift({ x: p.x, z: p.z, y: p.y });
      if (trail.length > TRAIL_MAX) trail.length = TRAIL_MAX;
    }
  });
  return (
    <group>
      {others.map((o) => (
        <Avatar key={o.id} id={o.id} name={o.name} />
      ))}
    </group>
  );
}

function Avatar({ id, name }: { id: string; name: string }) {
  const { scene, animations } = useGLTF(MODEL);
  // Each visitor has their own copy of the character and its skeleton.
  const body = useMemo(() => {
    const copy = cloneSkinned(scene);
    copy.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    return copy;
  }, [scene]);
  const mixer = useMemo(() => new THREE.AnimationMixer(body), [body]);
  const actions = useMemo(() => {
    const clip = (n: string) => animations.find((a) => a.name === n);
    return {
      Idle: clip("Idle") && mixer.clipAction(clip("Idle")!),
      Walk: clip("Walk") && mixer.clipAction(clip("Walk")!),
      Run: clip("Run") && mixer.clipAction(clip("Run")!),
    };
  }, [animations, mixer]);
  const gait = useRef<"Idle" | "Walk" | "Run">("Idle");
  const root = useRef<THREE.Group>(null);

  useEffect(() => {
    actions.Idle?.play();
    return () => {
      mixer.stopAllAction();
    };
  }, [actions, mixer]);

  const openVisitor = useWorld((s) => s.openVisitor);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const o = live.others.get(id);
    const g = root.current;
    if (!o || !g) return;
    // Someone following the player is drawn on the player's own path, a couple of metres back
    // each, walking or running as the player does (their own device may lag: a background tab
    // barely runs, and the connection adds a moment).
    const followers = useWorld.getState().followers;
    const place = followers.findIndex((f) => f.id === id);
    const spot = place >= 0 ? behind(2.2 * (place + 1)) : null;
    let pace = o.gait;
    if (spot) {
      o.tx = spot.x;
      o.tz = spot.z;
      o.ty = spot.y;
      o.th = spot.heading;
      pace = presenceState.gait;
    }
    // Ease toward where the live connection last placed them (it updates 8 times a second).
    const k = 1 - Math.exp(-dt * 10);
    o.x += (o.tx - o.x) * k;
    o.z += (o.tz - o.z) * k;
    o.y += (o.ty - o.y) * k;
    const turn = Math.atan2(Math.sin(o.th - o.heading), Math.cos(o.th - o.heading));
    o.heading += turn * k;
    g.position.set(o.x, o.y, o.z);
    g.rotation.y = o.heading + FACING;

    const next = pace === "Run" || pace === "Walk" ? pace : "Idle";
    if (next !== gait.current) {
      actions[gait.current]?.fadeOut(0.2);
      actions[next]?.reset().fadeIn(0.2).play();
      gait.current = next;
    }
    mixer.update(dt);
  });

  return (
    <group ref={root}>
      <primitive
        object={body}
        scale={CHARACTER_SCALE}
        onClick={(e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          openVisitor(id);
        }}
      />
      <NameTag id={id} name={name} />
    </group>
  );
}

/**
 * A visitor's name over their head, and their latest message in a bubble above it, painted into
 * the scene as a label that always faces the camera (clicking it opens their card).
 */
function NameTag({ id, name }: { id: string; name: string }) {
  const last = useWorld((s) => {
    for (let i = s.chat.length - 1; i >= 0; i--) if (s.chat[i]!.from === id) return s.chat[i]!;
    return null;
  });
  const following = useWorld((s) => s.following?.id === id);
  const openVisitor = useWorld((s) => s.openVisitor);
  // The bubble goes once it's been up a while.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!last) return;
    const left = BUBBLE_MS - (Date.now() - last.at);
    if (left <= 0) return;
    const t = setTimeout(() => setTick((n) => n + 1), left + 50);
    return () => clearTimeout(t);
  }, [last]);
  const bubble = last && Date.now() - last.at < BUBBLE_MS ? last.text : null;

  const { texture, aspect } = useMemo(
    () => paintTag(name, bubble, following),
    [name, bubble, following],
  );
  useEffect(() => () => texture.dispose(), [texture]);
  const height = bubble ? 1.5 : 0.42;
  return (
    <sprite
      position={[0, 2 * CHARACTER_SCALE + 0.35, 0]}
      center={[0.5, 0]}
      scale={[height * aspect, height, 1]}
      renderOrder={10}
      onClick={(e) => {
        e.stopPropagation();
        openVisitor(id);
      }}
    >
      <spriteMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

/** Paints a name pill (green when you're following them) and, above it, a speech bubble. */
function paintTag(name: string, bubble: string | null, following: boolean) {
  const scale = 4;
  const ctx = document.createElement("canvas").getContext("2d")!;
  const font = (w: number, s: number) => `${w} ${s * scale}px ui-sans-serif, system-ui, sans-serif`;
  ctx.font = font(600, 13);
  const nameW = ctx.measureText(name).width + 22 * scale;
  // Wrap the bubble's text to a few short lines.
  const lines: string[] = [];
  if (bubble) {
    ctx.font = font(500, 13);
    let line = "";
    for (const word of bubble.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > 190 * scale && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    lines.splice(4);
  }
  const lineH = 17 * scale;
  const bubbleW = bubble ? Math.max(...lines.map((l) => ctx.measureText(l).width)) + 24 * scale : 0;
  const bubbleH = bubble ? lines.length * lineH + 16 * scale : 0;
  const nameH = 24 * scale;
  const gap = bubble ? 8 * scale : 0;
  const width = Math.ceil(Math.max(nameW, bubbleW) + 8 * scale);
  const height = Math.ceil(bubbleH + gap + nameH + 4 * scale);
  const canvas = ctx.canvas;
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d")!;
  c.textAlign = "center";
  c.textBaseline = "middle";
  if (bubble) {
    c.fillStyle = "#ffffff";
    c.strokeStyle = "rgba(0,0,0,0.25)";
    c.lineWidth = 2 * scale;
    c.beginPath();
    c.roundRect((width - bubbleW) / 2, 2 * scale, bubbleW, bubbleH, 14 * scale);
    c.fill();
    c.stroke();
    c.fillStyle = "#111";
    c.font = font(500, 13);
    lines.forEach((l, i) => c.fillText(l, width / 2, 2 * scale + 8 * scale + lineH * (i + 0.5)));
  }
  const y = bubbleH + gap + 2 * scale;
  c.fillStyle = following ? "#4dff2a" : "rgba(0,0,0,0.7)";
  c.beginPath();
  c.roundRect((width - nameW) / 2, y, nameW, nameH, nameH / 2);
  c.fill();
  c.fillStyle = following ? "#000" : "#fff";
  c.font = font(600, 13);
  c.fillText(name, width / 2, y + nameH / 2 + scale);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, aspect: width / height };
}
