"use client";

import { useEffect, useSyncExternalStore } from "react";

import { useWorld } from "./store";

/**
 * The world's sounds, made in the browser with Web Audio (no audio files): footsteps that change
 * with the ground, jumps and landings, stepping into a plot and out again, the map, and a low
 * Martian wind under it all. Browsers only allow sound after the visitor has clicked or pressed a
 * key, so nothing plays (and no audio context exists) until then. On or off is remembered.
 */

/** What the player's feet are on. */
export type Surface = "sand" | "pave" | "tile";

const STORAGE_KEY = "actionverse.sound";

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let wind: { gain: GainNode; filter: BiquadFilterNode; howl: GainNode } | null = null;
/** How strongly the sand waves and the storm blow, 0–1 (the wind rises with them). */
let wavesLevel = 0;
let stormLevel = 0;

/** The wind's loudness and brightness for the storm, and silence while the tab is hidden. */
function setWind() {
  if (!ctx || !wind) return;
  const hidden = typeof document !== "undefined" && document.hidden;
  const t = ctx.currentTime;
  wind.gain.gain.setTargetAtTime(hidden ? 0 : 0.05 + wavesLevel * 0.05 + stormLevel * 0.24, t, 0.3);
  wind.filter.frequency.setTargetAtTime(380 + wavesLevel * 350 + stormLevel * 650, t, 0.3);
  wind.howl.gain.setTargetAtTime(hidden ? 0 : stormLevel * 0.07, t, 0.3);
}
let foot = 1;

// ── On and off ───────────────────────────────────────────────────────────────────────────────

let enabled = true;
let loaded = false;
const listeners = new Set<() => void>();

function isOn() {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    enabled = window.localStorage.getItem(STORAGE_KEY) !== "off";
  }
  return enabled;
}

export function setSoundOn(on: boolean) {
  enabled = on;
  loaded = true;
  window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  if (master && ctx) master.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.05);
  if (on) unlock();
  listeners.forEach((l) => l());
}

export function useSoundOn() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    isOn,
    () => true,
  );
}

// ── The audio graph ──────────────────────────────────────────────────────────────────────────

/** Starts sound; call from a click or key press. */
function unlock() {
  if (!ctx) {
    ctx = new AudioContext();
    const out = ctx.createDynamicsCompressor();
    out.threshold.value = -14;
    out.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = isOn() ? 0.8 : 0;
    master.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    startWind();
  }
  if (ctx.state === "suspended") void ctx.resume();
}

/** The context, when sound may play right now. */
function ready() {
  return ctx && master && noise && enabled && ctx.state === "running" ? ctx : null;
}

/** A low wind, always on, drifting in strength and pitch. */
function startWind() {
  if (!ctx || !master || !noise) return;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 380;
  filter.Q.value = 0.7;
  const gain = ctx.createGain();
  gain.gain.value = 0.05;
  // Slow, unrelated drifts, so the wind gusts rather than hums.
  const drift = (rate: number, depth: number, target: AudioParam) => {
    const lfo = ctx!.createOscillator();
    lfo.frequency.value = rate;
    const amount = ctx!.createGain();
    amount.gain.value = depth;
    lfo.connect(amount).connect(target);
    lfo.start();
  };
  drift(0.07, 180, filter.frequency);
  drift(0.11, 0.025, gain.gain);
  src.connect(filter).connect(gain).connect(master);
  src.start();

  // In a storm, a whistling howl rides on the wind: narrow-band noise sliding up and down.
  const howlSrc = ctx.createBufferSource();
  howlSrc.buffer = noise;
  howlSrc.loop = true;
  howlSrc.playbackRate.value = 0.8;
  const howlFilter = ctx.createBiquadFilter();
  howlFilter.type = "bandpass";
  howlFilter.frequency.value = 620;
  howlFilter.Q.value = 6;
  const howl = ctx.createGain();
  howl.gain.value = 0;
  drift(0.13, 220, howlFilter.frequency);
  drift(0.31, 90, howlFilter.frequency);
  howlSrc.connect(howlFilter).connect(howl).connect(master);
  howlSrc.start();

  wind = { gain, filter, howl };
  setWind();
}

type Shape = { at?: number; dur: number; gain: number; attack?: number; pan?: number };

/** Routes a sound through an envelope (and a little left or right) to the speakers. */
function envelope(c: AudioContext, { at = 0, dur, gain, attack = 0.004, pan = 0 }: Shape) {
  const t = c.currentTime + at;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  if (pan) {
    const p = c.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(master!);
  } else {
    g.connect(master!);
  }
  return { g, t };
}

/** A burst of filtered noise: grit, scuffs, whooshes. */
function hiss(shape: Shape & { type: BiquadFilterType; freq: number; to?: number; q?: number }) {
  const c = ready();
  if (!c) return;
  const { g, t } = envelope(c, shape);
  const src = c.createBufferSource();
  src.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = shape.type;
  f.Q.value = shape.q ?? 1;
  f.frequency.setValueAtTime(shape.freq, t);
  if (shape.to) f.frequency.exponentialRampToValueAtTime(shape.to, t + shape.dur);
  src.connect(f).connect(g);
  src.start(t, Math.random() * 1.5, shape.dur + 0.05);
}

/** A pitched note, optionally gliding: knocks, thuds and chimes. */
function tone(shape: Shape & { freq: number; to?: number; type?: OscillatorType }) {
  const c = ready();
  if (!c) return;
  const { g, t } = envelope(c, shape);
  const osc = c.createOscillator();
  osc.type = shape.type ?? "sine";
  osc.frequency.setValueAtTime(shape.freq, t);
  if (shape.to) osc.frequency.exponentialRampToValueAtTime(shape.to, t + shape.dur);
  osc.connect(g);
  osc.start(t);
  osc.stop(t + shape.dur + 0.05);
}

const vary = (n: number, by = 0.12) => n * (1 + (Math.random() - 0.5) * 2 * by);

// ── The sounds ───────────────────────────────────────────────────────────────────────────────

export const sound = {
  /** The weather's strength, 0–1 each, every frame; the wind follows it. */
  weather(waves: number, storm: number) {
    const settled = (now: number, was: number) =>
      Math.abs(now - was) < 0.02 && !(now === 0 && was > 0);
    if (settled(waves, wavesLevel) && settled(storm, stormLevel)) return;
    wavesLevel = waves;
    stormLevel = storm;
    setWind();
  },
  /** One footfall; feet alternate a little left and right. */
  step(surface: Surface, gait: "walk" | "run") {
    foot = -foot;
    const pan = foot * 0.12;
    if (gait === "walk") {
      // A walk rolls heel to toe: a soft heel, then a quieter scuff of the toe just after.
      switch (surface) {
        case "sand": // a soft crunch, grains sliding
          hiss({ type: "bandpass", freq: vary(520), q: 0.7, dur: 0.13, gain: 0.2, pan });
          hiss({ type: "highpass", freq: vary(3200), dur: 0.1, gain: 0.045, pan, at: 0.02 });
          hiss({
            type: "bandpass",
            freq: vary(1800),
            q: 1.2,
            dur: 0.07,
            gain: 0.05,
            pan,
            at: 0.09,
          });
          break;
        case "pave": // a tap on the kerbed base
          hiss({ type: "bandpass", freq: vary(1400), q: 1.3, dur: 0.06, gain: 0.16, pan });
          tone({ freq: vary(220), to: 160, dur: 0.05, gain: 0.05, pan });
          hiss({ type: "bandpass", freq: vary(2800), q: 2, dur: 0.04, gain: 0.04, pan, at: 0.08 });
          break;
        case "tile": // a hollow deck: a knock with a ring
          tone({ freq: vary(150), to: 110, type: "triangle", dur: 0.12, gain: 0.13, pan });
          tone({
            freq: vary(210),
            to: 170,
            type: "triangle",
            dur: 0.06,
            gain: 0.05,
            pan,
            at: 0.08,
          });
          break;
      }
      return;
    }
    // A run lands hard on the ball of the foot: one sharp, bright, louder strike, and the
    // rattle of kit.
    switch (surface) {
      case "sand": // a hard crunch and a spray of sand thrown back
        hiss({ type: "bandpass", freq: vary(800), q: 0.8, dur: 0.09, gain: 0.3, pan });
        hiss({ type: "highpass", freq: vary(3600), dur: 0.16, gain: 0.07, pan, at: 0.03 });
        break;
      case "pave":
        hiss({ type: "bandpass", freq: vary(2100), q: 1.2, dur: 0.05, gain: 0.28, pan });
        tone({ freq: vary(300), to: 190, dur: 0.04, gain: 0.08, pan });
        break;
      case "tile":
        tone({ freq: vary(190), to: 120, type: "triangle", dur: 0.09, gain: 0.22, pan });
        hiss({ type: "bandpass", freq: vary(3000), q: 2, dur: 0.04, gain: 0.1, pan });
        break;
    }
    tone({ freq: vary(2600, 0.2), type: "square", dur: 0.02, gain: 0.008, pan, at: 0.03 });
  },
  jump() {
    hiss({ type: "bandpass", freq: 420, to: 1500, q: 1.4, dur: 0.24, gain: 0.1, attack: 0.03 });
    tone({ freq: 170, to: 230, dur: 0.09, gain: 0.05 });
  },
  /** Touching down; `strength` 0–1 from how fast the fall was. */
  land(strength: number) {
    tone({ freq: 120, to: 42, dur: 0.22 + strength * 0.2, gain: 0.2 + strength * 0.35 });
    hiss({ type: "lowpass", freq: 700, dur: 0.18 + strength * 0.25, gain: 0.12 + strength * 0.25 });
  },
  /** Stepping onto a plot or subplot: it rises under the feet. */
  rise() {
    tone({ freq: 90, to: 140, type: "triangle", dur: 0.22, gain: 0.07, attack: 0.03 });
    tone({ freq: 660, to: 880, dur: 0.09, gain: 0.035, at: 0.04 });
  },
  enter() {
    hiss({ type: "bandpass", freq: 300, to: 2600, q: 0.8, dur: 0.6, gain: 0.12, attack: 0.15 });
    [523, 659, 784, 1047].forEach((freq, i) =>
      tone({ freq, type: "triangle", dur: 0.6, gain: 0.07, at: 0.08 + i * 0.07 }),
    );
  },
  leave() {
    hiss({ type: "bandpass", freq: 2400, to: 300, q: 0.8, dur: 0.55, gain: 0.1, attack: 0.1 });
    [784, 659, 523, 392].forEach((freq, i) =>
      tone({ freq, type: "triangle", dur: 0.5, gain: 0.06, at: 0.06 + i * 0.07 }),
    );
  },
  mapOpen() {
    hiss({ type: "bandpass", freq: 900, to: 3200, q: 0.9, dur: 0.22, gain: 0.08, attack: 0.04 });
  },
  mapClose() {
    hiss({ type: "bandpass", freq: 3200, to: 900, q: 0.9, dur: 0.2, gain: 0.07, attack: 0.03 });
  },
  /** A piece snapping into place, and one knocked down. */
  place() {
    tone({ freq: 190, to: 95, type: "triangle", dur: 0.12, gain: 0.16 });
    hiss({ type: "bandpass", freq: 1400, q: 1.2, dur: 0.06, gain: 0.08 });
  },
  remove() {
    hiss({ type: "bandpass", freq: 1800, to: 400, q: 0.9, dur: 0.22, gain: 0.1 });
    tone({ freq: 260, to: 120, dur: 0.14, gain: 0.06 });
  },
  /** A soft click: picking a plot, a button. */
  click() {
    tone({ freq: 1400, dur: 0.035, gain: 0.05 });
    tone({ freq: 2100, dur: 0.025, gain: 0.025, at: 0.012 });
  },
  /** Setting off on a route, and getting there. */
  go() {
    tone({ freq: 880, dur: 0.12, gain: 0.05 });
    tone({ freq: 1320, dur: 0.16, gain: 0.05, at: 0.08 });
  },
  arrive() {
    tone({ freq: 784, type: "triangle", dur: 0.25, gain: 0.06 });
    tone({ freq: 1047, type: "triangle", dur: 0.35, gain: 0.06, at: 0.1 });
  },
};

/**
 * Sound for what happens in the world (entering, the map, picking a plot), and starting sound on
 * the first click or key. Mount once.
 */
export function useSoundCues() {
  useEffect(() => {
    const start = () => unlock();
    window.addEventListener("pointerdown", start);
    window.addEventListener("keydown", start);
    // Quiet the wind while the tab is hidden.
    const visibility = () => {
      setWind();
    };
    document.addEventListener("visibilitychange", visibility);

    const stop = useWorld.subscribe((now, before) => {
      if (now.inside !== before.inside) {
        if (now.inside !== null) sound.enter();
        else sound.leave();
      }
      if (now.subplot !== before.subplot && now.subplot !== null) sound.rise();
      if (now.here !== before.here && now.here !== null && now.inside === null) sound.rise();
      if (now.mapOpen !== before.mapOpen) {
        if (now.mapOpen) sound.mapOpen();
        else sound.mapClose();
      }
      if (now.selected !== before.selected && now.selected !== null) sound.click();
      if (now.route && !before.route) sound.go();
      if (now.timeMode !== before.timeMode) sound.click();
      if (now.weather !== before.weather) sound.click();
      if (now.ownerColours !== before.ownerColours) sound.click();
      if (now.highlightMine !== before.highlightMine) sound.click();
    });
    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
      document.removeEventListener("visibilitychange", visibility);
      stop();
    };
  }, []);
}
