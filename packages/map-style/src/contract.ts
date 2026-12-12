import type { JobAiRoute } from "@actiontokens/ai";

/** One thing the AI is doing or did, shown live while it works. */
export type AgentStep = {
  id: string;
  label: string;
  status: "running" | "done" | "error";
  /** Outcome once finished, e.g. "3 proposed". */
  detail?: string;
};


// ─── Map style helper (the editor's "Ask AI", one job on the worker) ───

/**
 * One change the AI proposes to a map's style. The editor shows them to the person, who picks
 * which to apply (as one undo step). `@actiontokens/map-style` checks and applies them.
 */
export type StyleEdit =
  /** A paint or layout property of a style layer (a value or a Mapbox expression; null clears it). */
  | {
      op: "setProperty";
      layer: string;
      kind: "paint" | "layout";
      name: string;
      value: unknown;
    }
  | { op: "setVisibility"; layer: string; visible: boolean }
  /** A layer's filter (an expression; null removes it). */
  | { op: "setFilter"; layer: string; filter: unknown }
  | { op: "setZoomRange"; layer: string; minzoom?: number; maxzoom?: number }
  /** An option of an imported basemap (Mapbox Standard): lightPreset, colorWater…; null = default. */
  | { op: "setConfig"; importId: string; key: string; value: string | number | boolean | null }
  /** A whole-map setting; null turns it off. */
  | {
      op: "setRoot";
      key: "fog" | "lights" | "terrain" | "projection" | "snow" | "rain";
      value: unknown;
    }
  /** Swaps one font stack for another on every label layer. */
  | { op: "replaceFont"; from: string[]; to: string[] }
  /**
   * Whole-map edits: one edit changes many layers at once, so "make it warmer" or "roads 40%
   * wider" is a few edits instead of one per layer. Each covers `scope` (every layer when empty).
   * Colour changes: hue turns the colour wheel (degrees), saturation and lightness multiply
   * (1 = same), tint blends toward a colour (amount 0–1).
   */
  | {
      op: "adjustColors";
      scope?: EditScope;
      hue?: number;
      saturation?: number;
      lightness?: number;
      tint?: { color: string; amount: number };
    }
  /** Moves every colour near `from` (within `tolerance` degrees of hue) toward `to`, keeping its shade. */
  | { op: "recolor"; scope?: EditScope; from: string; to: string; tolerance?: number }
  /** Multiplies a width, size or radius on every layer in scope that has it. */
  | { op: "scaleSizes"; scope?: EditScope; property: ScalableProperty; factor: number }
  /** Every label in scope to one font family, keeping each label's weight (bold stays bold). */
  | { op: "setFontFamily"; scope?: EditScope; family: string };

/** Which layers a whole-map edit covers: layers in these groups, or with these ids. Empty = all. */
export type EditScope = { groups?: string[]; layers?: string[] };

/** Size properties scaleSizes can multiply. */
export const SCALABLE_PROPERTIES = [
  "line-width",
  "text-size",
  "circle-radius",
  "icon-size",
  "text-halo-width",
  "circle-stroke-width",
] as const;
export type ScalableProperty = (typeof SCALABLE_PROPERTIES)[number];

/**
 * One part of a large Ask AI request (Water & land, Roads, Labels…), done by its own model call
 * that sees only these layer groups in full. `groups` are layer group names from the map, plus
 * "Basemap options" and "Map settings"; empty means the whole map.
 */
export type MapStylePlanPart = { id: string; title: string; instruction: string; groups: string[] };

/** How the AI means to do a request, shown to the person before any edits are made. */
export type MapStylePlan = { summary: string; parts: MapStylePlanPart[] };

/**
 * What the portal queues: the map and which of its styles to change. The draft is read from
 * the database. mode "plan" only plans; mode "edit" (the default) makes the edits, part by part
 * when a plan is given; mode "look" looks at a picture of the previewed map and says what's off.
 */
export type MapStylePayload = {
  mapId: string;
  theme: "light" | "dark";
  prompt: string;
  mode?: "plan" | "edit" | "look";
  plan?: MapStylePlan;
  /** mode "look": the previewed map as a JPEG or PNG data URL. */
  image?: string;
  /** The plan job the plan came from (each plan runs once, without using another generation). */
  planJobId?: string;
  /** Earlier turns of this conversation (oldest first), so "a bit darker" has something to refer to. */
  history?: MapStyleTurn[];
  /** Colours the person wants the look built from (hex, at most 5). */
  palette?: string[];
  /** Plan group names the person limited the request to; none means the whole map. */
  scope?: string[];
  ai?: JobAiRoute;
};

/** One finished turn of an Ask AI conversation: what was asked and what the AI said it did. */
export type MapStyleTurn = { prompt: string; summary: string };

/** A short question when a request is too vague to act on, with 2–4 answers to pick from. */
export type MapStyleQuestion = { text: string; options: string[] };

/** What the AI saw in a picture of the previewed map: a verdict and up to 4 notes. */
export type MapStyleLook = {
  good: boolean;
  /** A problem it saw, and a follow-up request that would fix it. */
  notes: { text: string; ask: string }[];
};

/** A finished run: a short summary and the edits that passed the checks. */
export type MapStyleResult = {
  summary: string;
  edits: { id: string; label: string; edit: StyleEdit }[];
  /** Edits the model proposed that didn't pass (unknown layer, invalid value…), with why. */
  skipped: { label: string; reason: string }[];
  /** Planning runs: the plan to show (no edits yet). */
  plan?: MapStylePlan;
  /** Planning runs: set instead of a plan when the request is too vague. */
  question?: MapStyleQuestion;
  /** "look" runs: what the AI saw. */
  look?: MapStyleLook;
  /**
   * Set on a result so far, while a run made part by part is still going: how many of its parts
   * are done (their edits are in `edits`). The final result has none.
   */
  soFar?: { done: number; total: number };
};
