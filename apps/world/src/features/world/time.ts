import type { TimeMode } from "./store";

/** The light on Mars for one hour: a butterscotch sky by day, and its famous blue sunset. */
export type Light = {
  /** Sun direction, for the shadows. */
  sun: [number, number, number];
  /** 0 at night … 1 at noon. */
  daylight: number;
  /** Sky colours at the horizon and overhead; the fog is the horizon colour. */
  horizon: string;
  zenith: string;
  sunColour: string;
  /** The light from the whole sky: warm by day, moonlit blue at night (never black). */
  skyLight: string;
  label: "Day" | "Sunrise" | "Sunset" | "Night";
};

/** The hour (0–24) a mode stands for; "live" is the visitor's own clock. */
export function hourOf(mode: TimeMode, now = new Date()) {
  if (mode === "day") return 13;
  if (mode === "sunset") return 18.4;
  if (mode === "night") return 23;
  return now.getHours() + now.getMinutes() / 60;
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  const k = Math.min(1, Math.max(0, t));
  return `#${x
    .map((c, i) =>
      Math.round(c + (y[i]! - c) * k)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};

// By day the light from the sky is a clean, slightly warm white, so colours read true; the
// butterscotch stays in the sky itself and the distant haze.
const DAY = { horizon: "#e6bd98", zenith: "#b97a58", sun: "#fff6ea", sky: "#f4e6d8" };
const DUSK = { horizon: "#a9bcd0", zenith: "#3a2b3d", sun: "#c9dcff", sky: "#8b8fbf" };
const NIGHT = { horizon: "#2c2334", zenith: "#08070f", sun: "#9fb2ff", sky: "#5b6aa6" };

/** The light for an hour: the sun rises at 6 and sets at 19. */
export function lightAt(hour: number): Light {
  const t = (hour - 6) / 13; // 0 at sunrise, 1 at sunset
  const elevation = Math.sin(Math.PI * Math.min(Math.max(t, -0.15), 1.15));
  const azimuth = Math.PI * (0.15 + 0.7 * t);
  const daylight = Math.min(1, Math.max(0, elevation * 1.6));
  const golden = Math.max(0, 1 - Math.abs(elevation) * 3.5); // near the horizon
  const lit = elevation > -0.12;

  // Night → dusk → day, with the blue dusk strongest when the sun is low.
  const base = (key: keyof typeof DAY) =>
    lit
      ? mix(
          mix(NIGHT[key], DUSK[key], Math.min(1, (elevation + 0.12) * 6)),
          DAY[key],
          daylight * (1 - golden * 0.7),
        )
      : NIGHT[key];

  return {
    sun: [Math.cos(azimuth) * 100, Math.max(elevation, 0.08) * 80, Math.sin(azimuth) * -60],
    daylight,
    horizon: base("horizon"),
    zenith: base("zenith"),
    sunColour: base("sun"),
    skyLight: base("sky"),
    label:
      !lit || daylight === 0 ? "Night" : golden > 0.45 ? (t < 0.5 ? "Sunrise" : "Sunset") : "Day",
  };
}
