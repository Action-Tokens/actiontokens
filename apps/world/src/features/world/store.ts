import { create } from "zustand";

import type { Piece, PieceType, Placed } from "./build";

/**
 * Two kinds of state. React state (`useWorld`) is what the HUD shows and changes rarely.
 * `live` is written every frame (input, where the player is) and read in render loops, never
 * rendered by React, so walking doesn't re-render the page.
 */

/** Why building is locked: following someone, or being followed. */
export const lockText = (state: { following: Visitor | null; followers: Visitor[] }) =>
  state.following
    ? `Building is locked while you follow ${state.following.name}. Stop following to build.`
    : `Building is locked while ${state.followers.map((f) => f.name).join(", ")} ${
        state.followers.length === 1 ? "follows" : "follow"
      } you. Ask them to stop to build.`;

/** Whether building is locked (while following, or being followed). */
export const buildLocked = (state: { following: Visitor | null; followers: Visitor[] }) =>
  !!state.following || state.followers.length > 0;

/** Where the plot the visitor last went into is remembered between visits. */
export const RECENT_PLOT = "actionverse.recentPlot";

export type TimeMode = "live" | "day" | "sunset" | "night";

export type Point = { x: number; z: number };

/** Another visitor, as the HUD knows them. */
export type Visitor = { id: string; name: string };
/** A message between two visitors (kept in memory, never stored). */
export type Message = {
  from: string;
  name: string;
  to: string;
  toName: string;
  text: string;
  at: number;
};
/** A request: `follow` (they'd like to follow you) or `lead` (they'd like you to follow them). */
export type FollowRequest = { from: string; name: string; kind: "follow" | "lead"; at: number };

/** The weather: clear, sand blowing across the ground in waves, or a full sandstorm. */
export type Weather = "clear" | "waves" | "storm";

type WorldState = {
  /** The plot whose card is open. */
  selected: number | null;
  /** The plot under the pointer. */
  hovered: number | null;
  /** The plot the player stands on. */
  here: number | null;
  /** The plot the player is inside (walking among its subplots), and the subplot underfoot. */
  inside: number | null;
  subplot: number | null;
  /** The full map is open (it takes the keyboard while it is). */
  mapOpen: boolean;
  /** Where the player is walking on their own ("Walk here"), as waypoints; null when steering. */
  route: Point[] | null;
  /** Counts each move between places, so the screen can fade over the jump. */
  moves: number;
  timeMode: TimeMode;
  weather: Weather;
  /** What's built on each plot as shown (saved, plus edits in progress), and as last saved. */
  builds: Record<number, Piece[]>;
  saved: Record<number, Piece[]>;
  /** The plots the signed-in visitor owns: only these can be built on. */
  owned: Set<number>;
  /** Inside a plot: what's built on its subplots (by subplot index), shown and as saved. */
  subBuilds: Record<number, Piece[]>;
  subSaved: Record<number, Piece[]>;
  /** Inside a plot: its subplots grouped into blocks (by holder, side by side), as the HUD sees them. */
  subBlocks: number[][];
  /** Subplots leased to a tenant: theirs, not the owner's to build on. */
  subLeased: Set<number>;
  /** The subplot being built on (build mode inside a plot), or null. */
  buildSub: number | null;
  /** The plot build mode started on (its whole block is built on), or null. */
  buildPlot: number | null;
  /** Build a level above (+1) or below (−1) the one underfoot. */
  buildUp: number;
  /** The piece in hand, or the delete tool; quarter turns (R); material (T). */
  tool: PieceType | "delete";
  turn: number;
  material: number;
  /** Earlier versions of the block's plots being built, for undo. */
  history: Record<number, Piece[]>[];
  /** This visitor on the live connection, and the others in the same place. */
  self: Visitor | null;
  others: Visitor[];
  /** The visitor whose card is open. */
  visitor: string | null;
  chat: Message[];
  requests: FollowRequest[];
  /** Who this visitor is following (walking behind), and who is following them. */
  following: Visitor | null;
  followers: Visitor[];
  /** Owner colours on the buildings, or one calm palette. */
  ownerColours: boolean;
  /** Only the signed-in visitor's plots stand out. */
  highlightMine: boolean;
  select: (number: number | null) => void;
  hover: (number: number | null) => void;
  setHere: (number: number | null) => void;
  /** Step inside the plot underfoot. */
  goInside: () => void;
  /** Go straight inside a plot (following someone in). */
  enterPlot: (number: number) => void;
  /** A short warning shown at the top for a few seconds. */
  notice: { text: string; at: number } | null;
  warn: (text: string) => void;
  /** Back out to the settlement, onto the plot. */
  leavePlot: () => void;
  setSubplot: (index: number | null) => void;
  setMapOpen: (open: boolean) => void;
  /** Walk the player along these waypoints; null stops. */
  walk: (route: Point[] | null) => void;
  setTimeMode: (mode: TimeMode) => void;
  /** Switch to this weather, or back to clear if it's already blowing. */
  toggleWeather: (weather: Exclude<Weather, "clear">) => void;
  toggleOwnerColours: () => void;
  setSelf: (self: Visitor | null) => void;
  setOthers: (others: Visitor[]) => void;
  /** Open a visitor's card; `focus` puts the cursor in its message box (not when it opens itself). */
  openVisitor: (id: string | null, focus?: boolean) => void;
  visitorFocus: boolean;
  addMessage: (message: Message) => void;
  addRequest: (request: FollowRequest) => void;
  dropRequest: (from: string) => void;
  setFollowing: (visitor: Visitor | null) => void;
  setFollowers: (followers: Visitor[]) => void;
  setSavedBuilds: (builds: { plot: number; pieces: Piece[] }[]) => void;
  setOwned: (owned: Set<number>) => void;
  setSubBuilds: (builds: { index: number; pieces: Piece[] }[]) => void;
  /** Build on a subplot of the plot the visitor is inside (their own plot only). */
  startSubBuild: (index: number) => void;
  setSubBlocks: (blocks: number[][], leased: Set<number>) => void;
  /** Replace what's kept on some of the block's subplots (one undo step). */
  editSub: (changes: Record<number, Piece[]>) => void;
  startBuild: (plot: number) => void;
  /** Leave build mode; `keep` false puts back what was saved (a practice build). */
  stopBuild: (keep: boolean) => void;
  setTool: (tool: PieceType | "delete") => void;
  rotateTool: () => void;
  nextMaterial: () => void;
  setMaterial: (material: number) => void;
  setBuildUp: (up: number) => void;
  /** Replace what's kept on some of the block's plots (one undo step). */
  editBuild: (changes: Record<number, Piece[]>) => void;
  undoBuild: () => void;
  toggleHighlightMine: () => void;
};

export const useWorld = create<WorldState>((set) => ({
  selected: null,
  hovered: null,
  here: null,
  inside: null,
  subplot: null,
  route: null,
  mapOpen: false,
  moves: 0,
  timeMode: "live",
  weather: "clear",
  self: null,
  others: [],
  visitor: null,
  chat: [],
  requests: [],
  following: null,
  followers: [],
  owned: new Set(),
  subBuilds: {},
  subSaved: {},
  buildSub: null,
  subBlocks: [],
  subLeased: new Set(),
  builds: {},
  saved: {},
  buildPlot: null,
  buildUp: 0,
  tool: "wall",
  turn: 0,
  material: 0,
  history: [],
  ownerColours: true,
  highlightMine: false,
  select: (selected) => set({ selected }),
  hover: (hovered) => set({ hovered }),
  setHere: (here) => set({ here }),
  goInside: () =>
    set((state) => {
      const number = state.here;
      if (number === null || state.inside !== null) return {};
      live.returnTo = number;
      // Remembered, so the next visit starts on this plot (if it's the visitor's own).
      try {
        window.localStorage.setItem(RECENT_PLOT, String(number));
      } catch {
        // Private browsing: no memory, no matter.
      }
      return { inside: number, subplot: null, selected: null, route: null, moves: state.moves + 1 };
    }),
  enterPlot: (number) =>
    set((state) => {
      if (state.inside === number) return {};
      live.returnTo = number;
      return {
        inside: number,
        here: number,
        subplot: null,
        selected: null,
        route: null,
        buildSub: null,
        subBuilds: {},
        subSaved: {},
        moves: state.moves + 1,
      };
    }),
  notice: null,
  warn: (text) => set({ notice: { text, at: Date.now() } }),
  leavePlot: () =>
    set((state) => {
      if (state.inside === null) return {};
      return {
        inside: null,
        subplot: null,
        here: null,
        route: null,
        buildSub: null,
        subBuilds: {},
        subSaved: {},
        moves: state.moves + 1,
      };
    }),
  setSubplot: (subplot) => set({ subplot }),
  setMapOpen: (mapOpen) => {
    // Let go of held keys, so the player doesn't keep walking under the map.
    live.keys.clear();
    set({ mapOpen });
  },
  walk: (route) => set({ route: route?.length ? route : null }),
  setTimeMode: (timeMode) => set({ timeMode }),
  toggleWeather: (weather) =>
    set((state) => ({ weather: state.weather === weather ? "clear" : weather })),
  toggleOwnerColours: () => set((state) => ({ ownerColours: !state.ownerColours })),
  setSelf: (self) => set({ self }),
  setOthers: (others) => set({ others }),
  visitorFocus: true,
  openVisitor: (visitor, focus = true) => set({ visitor, visitorFocus: focus, selected: null }),
  addMessage: (message) => set((state) => ({ chat: [...state.chat.slice(-29), message] })),
  addRequest: (request) =>
    set((state) => ({
      requests: [...state.requests.filter((r) => r.from !== request.from), request],
    })),
  dropRequest: (from) =>
    set((state) => ({ requests: state.requests.filter((r) => r.from !== from) })),
  setFollowing: (following) => set({ following }),
  setFollowers: (followers) => set({ followers }),
  setSavedBuilds: (list) =>
    set((state) => {
      const saved = Object.fromEntries(list.map((b) => [b.plot, b.pieces]));
      // Keep the plot being built as it is; everything else shows what's saved.
      const builds = { ...saved };
      if (state.buildPlot !== null) builds[state.buildPlot] = state.builds[state.buildPlot] ?? [];
      return { saved, builds };
    }),
  setOwned: (owned) => set({ owned }),
  setSubBuilds: (list) =>
    set((state) => {
      const saved = Object.fromEntries(list.map((b) => [b.index, b.pieces]));
      const shown = { ...saved };
      if (state.buildSub !== null) shown[state.buildSub] = state.subBuilds[state.buildSub] ?? [];
      return { subSaved: saved, subBuilds: shown };
    }),
  startSubBuild: (index) =>
    set((state) =>
      state.following || state.followers.length > 0
        ? { notice: { text: lockText(state), at: Date.now() } }
        : // The owner builds on the subplots they hold; a leased one is its tenant's.
          state.inside !== null && state.owned.has(state.inside) && !state.subLeased.has(index)
          ? { buildSub: index, buildUp: 0, history: [], route: null }
          : {},
    ),
  setSubBlocks: (subBlocks, subLeased) => set({ subBlocks, subLeased }),
  editSub: (changes) =>
    set((state) => {
      if (state.buildSub === null) return {};
      const before = Object.fromEntries(
        Object.keys(changes).map((n) => [n, state.subBuilds[+n] ?? []]),
      );
      return {
        subBuilds: { ...state.subBuilds, ...changes },
        history: [...state.history.slice(-49), before],
      };
    }),
  // Only a plot's owner builds on it.
  startBuild: (plot) =>
    set((state) =>
      state.following || state.followers.length > 0
        ? { notice: { text: lockText(state), at: Date.now() } }
        : state.owned.has(plot)
          ? { buildPlot: plot, buildUp: 0, history: [], selected: null, route: null }
          : {},
    ),
  stopBuild: (keep) =>
    set((state) => {
      if (state.buildSub !== null) return { buildSub: null, history: [] };
      if (state.buildPlot === null) return {};
      // Practice: put back what's saved on every plot that was touched.
      const builds = { ...state.builds };
      if (!keep)
        for (const step of state.history)
          for (const number of Object.keys(step)) builds[+number] = state.saved[+number] ?? [];
      return { buildPlot: null, history: [], builds };
    }),
  setBuildUp: (buildUp) => set({ buildUp: Math.max(-1, Math.min(1, buildUp)) }),
  setTool: (tool) => set({ tool }),
  rotateTool: () => set((state) => ({ turn: (state.turn + 1) % 4 })),
  nextMaterial: () => set((state) => ({ material: (state.material + 1) % 3 })),
  setMaterial: (material) => set({ material }),
  editBuild: (changes) =>
    set((state) => {
      if (state.buildPlot === null) return {};
      const before = Object.fromEntries(
        Object.keys(changes).map((n) => [n, state.builds[+n] ?? []]),
      );
      return {
        builds: { ...state.builds, ...changes },
        history: [...state.history.slice(-49), before],
      };
    }),
  undoBuild: () =>
    set((state) => {
      if (state.history.length === 0) return {};
      if (state.buildSub !== null)
        return {
          subBuilds: { ...state.subBuilds, ...state.history[state.history.length - 1]! },
          history: state.history.slice(0, -1),
        };
      if (state.buildPlot === null) return {};
      return {
        builds: { ...state.builds, ...state.history[state.history.length - 1]! },
        history: state.history.slice(0, -1),
      };
    }),
  toggleHighlightMine: () => set((state) => ({ highlightMine: !state.highlightMine })),
}));

export const live = {
  keys: new Set<string>(),
  /** Touch joystick, -1…1 each way (y forward). */
  stick: { x: 0, y: 0 },
  running: false,
  /** Where the player stands; y is the height of their feet. */
  player: { x: 0, z: 0, y: 0, heading: 0 },
  /** The place the player last arrived in (a terrain key). */
  place: null as string | null,
  /** Camera orbit around the player. */
  orbit: { yaw: 0, pitch: 0.5, distance: 17 },
  /** The plot to arrive on when coming back out of one. */
  returnTo: null as number | null,
  /** How strongly the sand waves and the storm blow now, 0–1, easing toward the weather. */
  waves: 0,
  storm: 0,
  /** Where the piece in hand would go now (null: nowhere), worked out each frame in build mode. */
  buildTarget: null as Placed | null,
  /**
   * The other visitors in the same place, as the live connection last placed them (`to*`) and as
   * drawn (eased toward that), keyed by id.
   */
  others: new Map<
    string,
    {
      name: string;
      x: number;
      z: number;
      y: number;
      heading: number;
      gait: string;
      tx: number;
      tz: number;
      ty: number;
      th: number;
      /** When their reported position last changed (ms, performance.now()). */
      movedAt?: number;
    }
  >(),
  /** Where every visitor is ("settlement" or "plot-N"), from the live connection. */
  places: {} as Record<string, string>,
  /** Set to move the player somewhere at once (minimap, plot search). */
  teleport: null as Point | null,
};

// In development, the world's state on `window.__world`, for checking from the console.
if (typeof window !== "undefined" && process.env.NODE_ENV !== "production")
  (window as unknown as { __world: unknown }).__world = { live, useWorld };
