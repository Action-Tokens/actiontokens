"use client";

import { useAnimations, useGLTF } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { presenceState } from "../presence";
import { sound } from "../sound";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import type { Terrain } from "../terrain";
import { live, useWorld } from "../store";

const MODEL = "/models/soldier.glb";
/** How much bigger than life-size the character is drawn, so it reads well next to the plots. */
export const CHARACTER_SCALE = 1.5;
/** Speeds in m/s, matched to the walk and run animations (at that size) so the feet don't slide. */
const WALK = 2.1 * CHARACTER_SCALE;
const RUN = 5.6 * CHARACTER_SCALE;
const ACCEL = 10;
const TURN = 12;
const GRAVITY = 22;
const JUMP = 8.4;
/** The Soldier model's front faces −z; `heading` is the way it moves (0 = +z), so turn it round. */
const FACING = Math.PI;
const footPos = new THREE.Vector3();

/**
 * The moments in a clip (seconds) when a foot lands, found once by playing the clip on a copy of
 * the character and watching each foot's height: a foot has landed when, on its way down, it
 * comes within a fifth of its swing of the lowest it gets.
 */
function landingsOf(scene: THREE.Object3D, clip: THREE.AnimationClip): number[] {
  const rig = cloneSkinned(scene);
  const mixer = new THREE.AnimationMixer(rig);
  mixer.clipAction(clip).play();
  const feet = (["Left", "Right"] as const)
    .map((side) => rig.getObjectByName(`mixamorig${side}Foot`))
    .filter((bone): bone is THREE.Object3D => !!bone);
  const N = 120;
  const heights = feet.map(() => new Float32Array(N));
  for (let i = 0; i < N; i++) {
    mixer.setTime((clip.duration * i) / N);
    rig.updateMatrixWorld(true);
    feet.forEach((bone, f) => (heights[f]![i] = bone.getWorldPosition(footPos).y));
  }
  mixer.stopAllAction();
  const times: number[] = [];
  for (const h of heights) {
    const low = Math.min(...h);
    const high = Math.max(...h);
    const down = low + (high - low) * 0.2;
    for (let i = 0; i < N; i++) {
      const prev = h[(i - 1 + N) % N]!;
      if (prev > down && h[i]! <= down) times.push((clip.duration * i) / N);
    }
  }
  return times.sort((a, b) => a - b);
}
/** In development, the footsteps heard, so their timing can be checked from the console. */
const stepLog: { t: number; foot: number; gait: string }[] = [];
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production")
  (window as unknown as { __steps: typeof stepLog }).__steps = stepLog;

type Gait = "Idle" | "Walk" | "Run";

/**
 * The visitor: a person who walks and runs like in a game. WASD or the touch stick moves them
 * relative to the camera, with momentum; Shift runs; Space jumps. They arrive by dropping onto a
 * road, step up kerbs and onto the hexagons, and the HUD is told which plot they stand on.
 */
export function Player({ terrain }: { terrain: Terrain }) {
  const root = useRef<THREE.Group>(null);
  const { scene, animations } = useGLTF(MODEL);
  const { actions } = useAnimations(animations, root);
  const gait = useRef<Gait>("Idle");
  const velocity = useRef(new THREE.Vector2());
  const vertical = useRef({ y: 0, vy: 0, grounded: true });
  // When each foot lands in the walk and the run, and where the clips were last frame.
  const footfalls = useMemo(() => {
    const clip = (name: string) => animations.find((a) => a.name === name);
    const walk = clip("Walk");
    const run = clip("Run");
    return {
      Walk: walk ? landingsOf(scene, walk) : [],
      Run: run ? landingsOf(scene, run) : [],
    };
  }, [scene, animations]);
  const lastGait = useRef<Gait>("Idle");
  const lastTime = useRef(0);
  const limit = terrain.limit;

  useEffect(() => {
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
  }, [scene]);

  useEffect(() => {
    actions.Idle?.reset().play();
  }, [actions]);

  // A remount (a scene reload, a texture loading) keeps where the player is: start from their
  // feet rather than the default height.
  useEffect(() => {
    if (live.place) vertical.current = { y: live.player.y, vy: 0, grounded: false };
  }, []);

  // Space to jump (held keys are read every frame; a jump is one press).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || isTyping(e)) return;
      e.preventDefault();
      if (vertical.current.grounded) {
        vertical.current.vy = JUMP;
        vertical.current.grounded = false;
        sound.jump();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setGait = (next: Gait) => {
    if (gait.current === next) return;
    const from = actions[gait.current];
    const to = actions[next];
    if (!to) return;
    to.reset().setEffectiveWeight(1).fadeIn(0.22).play();
    from?.fadeOut(0.22);
    gait.current = next;
  };

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const p = live.player;

    // Arrive whenever the place changes (dropped from the sky, or straight onto the ground), before
    // anything else this frame, so the new place never sees where the player stood in the old one.
    if (live.place !== terrain.key) {
      live.place = terrain.key;
      const at = terrain.arrive();
      p.x = at.x;
      p.z = at.z;
      p.heading = at.heading;
      // The camera looks the way the player arrives facing.
      live.orbit.yaw = at.heading + Math.PI;
      live.teleport = null;
      velocity.current.set(0, 0);
      vertical.current = { y: at.drop ? 18 : 0.6, vy: 0, grounded: false };
    }

    if (live.teleport) {
      p.x = live.teleport.x;
      p.z = live.teleport.z;
      velocity.current.set(0, 0);
      live.teleport = null;
      // A jump ends any walk under way.
      useWorld.getState().walk(null);
    }

    // Input, as forward/right in the camera's frame.
    const k = live.keys;
    const fwd =
      (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) -
      (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0) +
      live.stick.y;
    const right =
      (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) -
      (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0) +
      live.stick.x;
    const amount = Math.min(1, Math.hypot(fwd, right));
    const running = k.has("ShiftLeft") || k.has("ShiftRight") || live.running;

    // The direction wanted, turned into the world from where the camera looks.
    const yaw = live.orbit.yaw;
    const want = new THREE.Vector2();
    const world = useWorld.getState();
    // Steering takes over from walking on a route, or from following someone.
    if (amount > 0.05 && world.route) world.walk(null);
    // Following goes on until either side stops it: steering only takes over for a moment.
    const leader = world.following ? live.others.get(world.following.id) : undefined;
    if (leader && amount <= 0.05 && !world.route) {
      // Following: keep a couple of metres behind them, walking when they walk and running
      // when they run (and running to catch up when far behind).
      const bx = leader.x - Math.sin(leader.heading) * 2.2;
      const bz = leader.z - Math.cos(leader.heading) * 2.2;
      const dx = bx - p.x;
      const dz = bz - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.6) {
        const pace = leader.gait === "Run" || dist > 6 ? RUN : WALK;
        const speed = Math.min(pace, Math.max(dist * 2, leader.gait === "Idle" ? 0 : WALK));
        want.set(dx / dist, dz / dist).multiplyScalar(speed);
      }
      // Far behind (a teleport, a long way round): catch up at once.
      if (dist > 40) live.teleport = { x: bx, z: bz };
    } else if (world.route && amount <= 0.05) {
      // Walking a route ("Walk here"): head for the next waypoint, running when it's far.
      const route = world.route;
      const next = route[0]!;
      const dx = next.x - p.x;
      const dz = next.z - p.z;
      const dist = Math.hypot(dx, dz);
      const last = route.length === 1;
      if (dist < (last ? 0.25 : 0.9)) {
        if (last) sound.arrive();
        world.walk(route.slice(1));
      } else {
        const remaining = route.reduce(
          (sum, q, i) =>
            sum + (i ? Math.hypot(q.x - route[i - 1]!.x, q.z - route[i - 1]!.z) : dist),
          0,
        );
        // Slow down on the last couple of metres so the arrival isn't a skid.
        const speed = remaining > 12 ? RUN : Math.max(1.2, Math.min(WALK, remaining * 1.5));
        want.set(dx / dist, dz / dist).multiplyScalar(speed);
      }
    } else if (amount > 0.05) {
      const dx = Math.sin(yaw) * -fwd + Math.cos(yaw) * right;
      const dz = Math.cos(yaw) * -fwd - Math.sin(yaw) * right;
      want
        .set(dx, dz)
        .normalize()
        .multiplyScalar((running ? RUN : WALK) * amount);
    }
    // Momentum: speed up and slow down over a moment, as in a game, never instantly.
    velocity.current.lerp(want, 1 - Math.exp(-dt * ACCEL));
    const speed = velocity.current.length();

    // Inside something solid (a wall just built where the player stands): step out to the
    // nearest free spot at once, rather than being stuck in it.
    const feet = vertical.current.y;
    if (terrain.solid?.(p.x, p.z, feet)) {
      search: for (let r = 0.15; r <= 2; r += 0.15)
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          const x = p.x + Math.cos(a) * r;
          const z = p.z + Math.sin(a) * r;
          if (!terrain.solid(x, z, feet)) {
            p.x = x;
            p.z = z;
            break search;
          }
        }
    }

    const nx = Math.min(limit.maxX, Math.max(limit.minX, p.x + velocity.current.x * dt));
    const nz = Math.min(limit.maxZ, Math.max(limit.minZ, p.z + velocity.current.y * dt));
    // Walls stop the player; sliding along them, as in a game, rather than sticking.
    const solid = terrain.solid;
    if (!solid?.(nx, nz, vertical.current.y)) {
      p.x = nx;
      p.z = nz;
    } else if (!solid(nx, p.z, vertical.current.y)) {
      p.x = nx;
      velocity.current.y = 0;
    } else if (!solid(p.x, nz, vertical.current.y)) {
      p.z = nz;
      velocity.current.x = 0;
    } else {
      velocity.current.set(0, 0);
    }

    if (speed > 0.15) {
      const target = Math.atan2(velocity.current.x, velocity.current.y);
      const turn = Math.atan2(Math.sin(target - p.heading), Math.cos(target - p.heading));
      p.heading += turn * Math.min(1, dt * TURN);
    }

    // What's underfoot, and how high the floor is there.
    const floor = terrain.step(p.x, p.z, vertical.current.y);

    // Gravity and jumping; stepping up onto a tile is instant, stepping off is a short fall.
    const v = vertical.current;
    if (v.grounded) {
      v.y = v.y < floor ? floor : v.y;
      if (v.y > floor + 0.02) v.grounded = false;
      else v.y += (floor - v.y) * Math.min(1, dt * 20);
    }
    if (!v.grounded) {
      v.vy -= GRAVITY * dt;
      v.y += v.vy * dt;
      if (v.y <= floor) {
        // A thud for a real fall (a jump, a drop from the sky), not for stepping off a kerb.
        if (v.vy < -4) sound.land(Math.min(1, -v.vy / 24));
        v.y = floor;
        v.vy = 0;
        v.grounded = true;
      }
    }

    if (root.current) {
      root.current.position.set(p.x, v.y, p.z);
      p.y = v.y;
      root.current.rotation.y = p.heading + FACING;
    }

    const next: Gait = speed < 0.25 ? "Idle" : speed > (WALK + RUN) / 2 ? "Run" : "Walk";
    setGait(next);
    presenceState.gait = next;

    // Footsteps: a step sounds as the animation reaches the moment a foot lands.
    const clipNow = next === "Idle" ? null : actions[next];
    const times = next === "Idle" ? null : footfalls[next];
    if (clipNow && times && v.grounded && lastGait.current === next) {
      const now = clipNow.time;
      const before = lastTime.current;
      // Crossed a landing since the last frame (the clip loops, so wrap round its end).
      const crossed = (t: number) =>
        now >= before ? t > before && t <= now : t > before || t <= now;
      for (let i = 0; i < times.length; i++) {
        if (!crossed(times[i]!)) continue;
        sound.step(terrain.underfoot(), next === "Run" ? "run" : "walk");
        if (process.env.NODE_ENV !== "production")
          stepLog.push({ t: performance.now(), foot: i, gait: next });
      }
    }
    lastGait.current = next;
    lastTime.current = clipNow?.time ?? 0;

    // Keep the stride matched to the ground speed.
    const action = actions[gait.current];
    if (action && next !== "Idle") action.timeScale = speed / (next === "Run" ? RUN : WALK);
  });

  return (
    <group ref={root}>
      <primitive object={scene} scale={CHARACTER_SCALE} />
    </group>
  );
}

useGLTF.preload(MODEL);

export const isTyping = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
};

/**
 * Third-person camera: follows the player over the shoulder, turned by dragging (mouse, or one
 * finger on the world), zoomed with the wheel or a pinch.
 */
/** The height the camera looks at: the character's chest. */
const EYE = 1.5 * CHARACTER_SCALE;

export function CameraRig() {
  const { camera, gl } = useThree();
  const look = useRef(new THREE.Vector3());

  useEffect(() => {
    const el = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const zoom = (by: number) => {
      live.orbit.distance = Math.min(50, Math.max(5, live.orbit.distance + by));
    };
    const down = (e: PointerEvent) => pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const move = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      if (pointers.size === 1) {
        live.orbit.yaw -= (e.clientX - last.x) * 0.006;
        live.orbit.pitch = Math.min(
          1.3,
          Math.max(0.08, live.orbit.pitch + (e.clientY - last.y) * 0.004),
        );
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinch) zoom((pinch - d) * 0.04);
        pinch = d;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(e.deltaY * 0.01);
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
    };
  }, [gl]);

  useFrame((_, dt) => {
    const { yaw, pitch, distance } = live.orbit;
    const p = live.player;
    const target = new THREE.Vector3(p.x, EYE, p.z);
    const want = new THREE.Vector3(
      p.x + Math.sin(yaw) * Math.cos(pitch) * distance,
      EYE + Math.sin(pitch) * distance,
      p.z + Math.cos(yaw) * Math.cos(pitch) * distance,
    );
    const ease = 1 - Math.exp(-dt * 8);
    camera.position.lerp(want, ease);
    look.current.lerp(target, 1 - Math.exp(-dt * 14));
    camera.lookAt(look.current);
  });

  return null;
}
