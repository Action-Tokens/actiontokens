"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { sound } from "../sound";
import { live, useWorld } from "../store";

/**
 * Martian weather: sand waves and the sandstorm, made to look natural and cost little.
 *
 * Sand waves are thin, sparse ribbons of sand sliding over the ground on the wind, coming and
 * going in bands. A sandstorm adds a second, faster layer just above the ground, fine grit
 * flying past, an orange haze that closes in, a veiled sky and a dimmed sun. Both build up and
 * die down over a few seconds, and the wind's direction drifts slowly.
 *
 * Cheap by design: the sand is a few texture reads of one small noise texture (no noise maths
 * per pixel), on sheets only as big as the player can see; the grit is moved on the GPU (no
 * per-frame work in JavaScript); nothing is drawn while the weather is clear.
 */

/** The sheets' half-size, and where the sand has faded out (metres from the player). */
const SHEET = 45;
const FADE = 40;
/** Flying grit in a storm: how many, in a box this big round the player. */
const GRAINS = 700;
const SPAN = 26;
const HEIGHT = 7;
/** The haze in a full storm. */
const HAZE = new THREE.Color("#c17a45");

/**
 * The sheets: the ground one carries the sand waves; the one above only blows in a storm.
 * `density` is how much of the sheet is sand (lower is sparser).
 */
const SHEETS = [
  { y: 0.08, waves: 0.7, storm: 0.85, scale: 1, speed: 1, density: 0.6 },
  { y: 1.1, waves: 0, storm: 0.45, scale: 0.6, speed: 1.5, density: 0.5 },
];

/** Smooth random values to read the sand's pattern from: 128×128, tiled, filtered by the GPU. */
function noiseTexture() {
  const size = 128;
  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(Math.random() * 256);
  const t = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const sheetVertex = /* glsl */ `
  varying vec2 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const sheetFragment = /* glsl */ `
  precision mediump float;
  uniform sampler2D uNoise;
  uniform float uFlow;
  uniform float uStrength;
  uniform float uScale;
  uniform float uDensity;
  uniform vec2 uWind;
  uniform vec2 uCentre;
  uniform vec3 uColour;
  varying vec2 vWorld;

  void main() {
    // Along the wind and across it: streaks are long along it and narrow across.
    vec2 across = vec2(-uWind.y, uWind.x);
    float u = dot(vWorld, uWind) * uScale;
    float v = dot(vWorld, across) * uScale;
    // Three reads of one noise texture: a slow warp, the streaks, and finer grain within them.
    float warp = texture2D(uNoise, vec2(u * 0.004 - uFlow * 0.05, v * 0.02)).r;
    float streaks = texture2D(uNoise, vec2(u * 0.012 - uFlow * 0.4, v * 0.11 + warp * 0.6)).r;
    float grain = texture2D(uNoise, vec2(u * 0.05 - uFlow * 1.2, v * 0.35)).r;
    float f = streaks * 0.75 + grain * 0.25;
    float sand = smoothstep(1.0 - uDensity * 0.55, 1.0 - uDensity * 0.2, f);
    // Bands of sand come through in waves, then the ground is clear a while.
    float band = smoothstep(0.35, 0.75, sin(u * 0.05 - uFlow * 1.6 + warp * 4.0) * 0.5 + 0.5);
    float edge = 1.0 - smoothstep(0.5, 1.0, distance(vWorld, uCentre) / ${FADE.toFixed(1)});
    float alpha = sand * (0.25 + 0.75 * band) * edge * uStrength * 0.6;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColour * (0.85 + 0.3 * grain), alpha);
    #include <colorspace_fragment>
  }
`;

const gritVertex = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;
  uniform vec2 uCentre;
  uniform vec2 uWind;
  attribute float aSpeed;
  varying float vAlpha;
  void main() {
    // Each grain flies along the wind at its own speed, wrapping round a box that follows the
    // player, all worked out here on the GPU.
    vec3 p = position;
    float travel = uTime * (9.0 + aSpeed * 9.0);
    vec2 moved = p.xz + uWind * travel;
    vec2 local = mod(moved - uCentre + ${SPAN.toFixed(1)}, ${(SPAN * 2).toFixed(1)}) - ${SPAN.toFixed(1)};
    float y = p.y + sin(uTime * 1.3 + aSpeed * 20.0) * 0.4;
    vec4 view = viewMatrix * vec4(uCentre.x + local.x, y, uCentre.y + local.y, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = (2.0 + aSpeed * 2.5) * (12.0 / max(1.0, -view.z));
    vAlpha = uStrength * (1.0 - smoothstep(${(SPAN * 0.6).toFixed(1)}, ${SPAN.toFixed(1)}, length(local)));
  }
`;

const gritFragment = /* glsl */ `
  precision mediump float;
  uniform vec3 uColour;
  varying float vAlpha;
  void main() {
    // A soft round dot, without a texture.
    float d = length(gl_PointCoord - 0.5);
    float a = vAlpha * (1.0 - smoothstep(0.2, 0.5, d)) * 0.7;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColour, a);
    #include <colorspace_fragment>
  }
`;

export function Weather({ haze, far }: { haze: string; far: number }) {
  const weather = useWorld((s) => s.weather);
  const scene = useThree((s) => s.scene);
  const noise = useMemo(noiseTexture, []);
  const wind = useMemo(() => new THREE.Vector2(-1, 0.15).normalize(), []);
  const centre = useMemo(() => new THREE.Vector2(), []);
  const materials = useMemo(
    () =>
      SHEETS.map(
        (s) =>
          new THREE.ShaderMaterial({
            vertexShader: sheetVertex,
            fragmentShader: sheetFragment,
            transparent: true,
            depthWrite: false,
            uniforms: {
              uNoise: { value: noise },
              uFlow: { value: 0 },
              uStrength: { value: 0 },
              uScale: { value: s.scale },
              uDensity: { value: s.density },
              uWind: { value: wind },
              uCentre: { value: centre },
              uColour: { value: new THREE.Color("#e2b07f") },
            },
          }),
      ),
    [noise, wind, centre],
  );
  const grit = useMemo(() => {
    const positions = new Float32Array(GRAINS * 3);
    const speeds = new Float32Array(GRAINS);
    for (let i = 0; i < GRAINS; i++) {
      positions[i * 3] = (Math.random() * 2 - 1) * SPAN;
      positions[i * 3 + 1] = 0.2 + Math.random() * HEIGHT;
      positions[i * 3 + 2] = (Math.random() * 2 - 1) * SPAN;
      speeds[i] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
    const material = new THREE.ShaderMaterial({
      vertexShader: gritVertex,
      fragmentShader: gritFragment,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 0 },
        uCentre: { value: centre },
        uWind: { value: wind },
        uColour: { value: new THREE.Color("#f0c08e") },
      },
    });
    return { geometry, material };
  }, [centre, wind]);

  useEffect(
    () => () => {
      materials.forEach((m) => m.dispose());
      grit.geometry.dispose();
      grit.material.dispose();
      noise.dispose();
    },
    [materials, grit, noise],
  );

  const sheets = useRef<(THREE.Mesh | null)[]>([]);
  const gritPoints = useRef<THREE.Points>(null);
  const veil = useRef<THREE.Mesh>(null);
  const calm = useMemo(() => new THREE.Color(), []);
  const flow = useRef(0);

  useFrame(({ clock, camera }, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    // Ease toward the weather chosen: the storm brings the sand waves with it.
    const ease = (now: number, target: number) =>
      now +
      Math.sign(target - now) * Math.min(Math.abs(target - now), (target > now ? 0.3 : 0.4) * dt);
    live.waves = ease(live.waves, weather === "clear" ? 0 : 1);
    live.storm = ease(live.storm, weather === "storm" ? 1 : 0);
    const { waves, storm } = live;
    sound.weather(waves, storm);

    // The haze: from the hour's own toward thick orange dust.
    const fog = scene.fog as THREE.Fog | null;
    if (fog && (storm > 0 || fog.near !== 90)) {
      calm.set(haze);
      fog.color.copy(calm).lerp(HAZE, storm * 0.85);
      fog.near = THREE.MathUtils.lerp(90, 8, storm);
      fog.far = THREE.MathUtils.lerp(far, 95, storm);
    }
    if (veil.current) {
      veil.current.visible = storm > 0.01;
      if (veil.current.visible) {
        veil.current.position.copy(camera.position);
        const m = veil.current.material as THREE.MeshBasicMaterial;
        m.opacity = 0.6 * storm;
        m.color.copy(fog?.color ?? HAZE);
      }
    }

    const any = waves > 0.01 || storm > 0.01;
    if (!any) {
      for (const mesh of sheets.current) if (mesh) mesh.visible = false;
      if (gritPoints.current) gritPoints.current.visible = false;
      return;
    }

    // The wind gusts, and its direction drifts a little.
    const t = clock.elapsedTime;
    const gust = 1 + Math.sin(t * 0.6) * 0.25 + Math.sin(t * 1.9) * 0.1;
    const angle = Math.PI + 0.15 + Math.sin(t * 0.05) * 0.25;
    wind.set(Math.cos(angle), Math.sin(angle));
    flow.current += dt * gust * (0.5 + storm * 1.2);
    centre.set(live.player.x, live.player.z);

    SHEETS.forEach((s, i) => {
      const mesh = sheets.current[i];
      const strength = Math.max(s.waves * waves, s.storm * storm);
      if (!mesh) return;
      mesh.visible = strength > 0.01;
      if (!mesh.visible) return;
      mesh.position.set(live.player.x, s.y, live.player.z);
      const u = materials[i]!.uniforms;
      u.uStrength!.value = strength;
      u.uFlow!.value = flow.current * s.speed;
      (u.uColour!.value as THREE.Color).set(storm > 0.5 ? "#d49a64" : "#e2b07f");
    });

    if (gritPoints.current) {
      gritPoints.current.visible = storm > 0.01;
      grit.material.uniforms.uTime!.value = t;
      grit.material.uniforms.uStrength!.value = storm;
    }
  });

  return (
    <>
      <mesh ref={veil} visible={false} renderOrder={-1}>
        <sphereGeometry args={[400, 16, 8]} />
        <meshBasicMaterial
          side={THREE.BackSide}
          transparent
          opacity={0}
          depthWrite={false}
          fog={false}
        />
      </mesh>
      {SHEETS.map((s, i) => (
        <mesh
          key={s.y}
          ref={(m) => {
            sheets.current[i] = m;
          }}
          visible={false}
          rotation-x={-Math.PI / 2}
          material={materials[i]}
          frustumCulled={false}
          renderOrder={2 + i}
        >
          <planeGeometry args={[SHEET * 2, SHEET * 2]} />
        </mesh>
      ))}
      <points
        ref={gritPoints}
        geometry={grit.geometry}
        material={grit.material}
        visible={false}
        frustumCulled={false}
      />
    </>
  );
}
