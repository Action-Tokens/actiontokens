import { randomBytes, randomUUID } from "node:crypto";

/**
 * Who is in the world right now, kept in memory only (nothing is stored): each visitor's
 * position, and the messages and follow requests passing between them. Visitors get a stream of
 * events (server-sent events) and send their moves and messages back as small posts.
 *
 * One process holds it all, which suits one server (development, or a single `next start`); more
 * servers behind a balancer would each see only their own visitors.
 */

export type Gait = "Idle" | "Walk" | "Run";

type Visitor = {
  id: string;
  /** Proves a post comes from this visitor's own stream. */
  token: string;
  name: string;
  signedIn: boolean;
  x: number;
  z: number;
  y: number;
  heading: number;
  gait: Gait;
  /** "settlement", or "plot-N" inside a plot: visitors only see others in the same place. */
  place: string;
  seen: number;
  /** For rate-limiting messages. */
  said: number[];
  send: (event: string, data: unknown) => void;
};

type Hub = {
  visitors: Map<string, Visitor>;
  timer: ReturnType<typeof setInterval> | null;
  /** The latest tick (a reload in development swaps it in without restarting the timer). */
  run?: () => void;
};

// Kept on globalThis so a hot reload in development doesn't drop everyone.
const hub: Hub = ((globalThis as { __actionversePresence?: Hub }).__actionversePresence ??= {
  visitors: new Map(),
  timer: null,
});

/** How often everyone is told where everyone else is, and when a quiet visitor is dropped. */
const TICK_MS = 125;
const GONE_MS = 20_000;
const MAX_TEXT = 140;
const MESSAGES_PER_10S = 6;

let ticks = 0;

function tick() {
  const now = Date.now();
  for (const v of hub.visitors.values()) if (now - v.seen > GONE_MS) leave(v.id);
  if (hub.visitors.size === 0) {
    if (hub.timer) clearInterval(hub.timer);
    hub.timer = null;
    return;
  }
  // Each visitor gets the others in the same place, as compact rows.
  const byPlace = new Map<string, Visitor[]>();
  for (const v of hub.visitors.values()) {
    const list = byPlace.get(v.place);
    if (list) list.push(v);
    else byPlace.set(v.place, [v]);
  }
  for (const v of hub.visitors.values()) {
    const others = (byPlace.get(v.place) ?? [])
      .filter((o) => o.id !== v.id)
      .map((o) => [
        o.id,
        o.name,
        +o.x.toFixed(2),
        +o.z.toFixed(2),
        +o.y.toFixed(2),
        +o.heading.toFixed(2),
        o.gait,
      ]);
    v.send("world", others);
  }
  // Once a second, where everyone is (in the settlement, or inside which plot), so a follower
  // can go where the one they follow went.
  if (++ticks % 8 === 0) {
    const places = Object.fromEntries([...hub.visitors.values()].map((v) => [v.id, v.place]));
    for (const v of hub.visitors.values()) v.send("places", places);
  }
}

hub.run = tick;

/** A new visitor: named from their account, or "Guest" and a number. */
export function join(
  name: string | null,
  send: (event: string, data: unknown) => void,
): { id: string; token: string; name: string } {
  const id = randomUUID();
  const token = randomBytes(16).toString("hex");
  const shown = name ?? `Guest ${parseInt(id.slice(0, 6), 16) % 10000}`;
  hub.visitors.set(id, {
    id,
    token,
    name: shown,
    signedIn: !!name,
    x: 0,
    z: 0,
    y: 0,
    heading: 0,
    gait: "Idle",
    place: "settlement",
    seen: Date.now(),
    said: [],
    send,
  });
  hub.timer ??= setInterval(() => hub.run?.(), TICK_MS);
  return { id, token, name: shown };
}

export function leave(id: string) {
  const v = hub.visitors.get(id);
  if (!v) return;
  hub.visitors.delete(id);
  // Anyone following them, or being led, hears they've gone.
  for (const o of hub.visitors.values()) o.send("gone", { id });
}

/** The visitor a post comes from, if its token matches. */
function from(id: string, token: string) {
  const v = hub.visitors.get(id);
  return v && v.token === token ? v : null;
}

export type Post =
  | { type: "move"; x: number; z: number; y: number; heading: number; gait: Gait; place: string }
  | { type: "say"; to: string; text: string }
  | { type: "follow"; to: string; kind: "follow" | "lead" }
  | { type: "reply"; to: string; kind: "follow" | "lead"; accept: boolean }
  | { type: "unfollow"; to: string };

const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);

/** Handles one post from a visitor; returns an error message, or null when it was fine. */
export function receive(id: string, token: string, post: Post): string | null {
  const v = from(id, token);
  if (!v) return "Not connected";
  v.seen = Date.now();
  switch (post.type) {
    case "move": {
      if (![post.x, post.z, post.y, post.heading].every(finite)) return "Bad position";
      v.x = post.x;
      v.z = post.z;
      v.y = post.y;
      v.heading = post.heading;
      v.gait = post.gait === "Run" || post.gait === "Walk" ? post.gait : "Idle";
      v.place = /^(settlement|plot-\d{1,6})$/.test(post.place) ? post.place : "settlement";
      return null;
    }
    case "say": {
      const to = hub.visitors.get(post.to);
      if (!to) return "They've left";
      const text = String(post.text).replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
      if (!text) return null;
      const now = Date.now();
      v.said = v.said.filter((t) => now - t < 10_000);
      if (v.said.length >= MESSAGES_PER_10S) return "Slow down a little";
      v.said.push(now);
      const message = { from: v.id, name: v.name, to: to.id, toName: to.name, text, at: now };
      to.send("say", message);
      v.send("say", message);
      return null;
    }
    case "follow": {
      const to = hub.visitors.get(post.to);
      if (!to) return "They've left";
      to.send("follow", {
        from: v.id,
        name: v.name,
        kind: post.kind === "lead" ? "lead" : "follow",
      });
      return null;
    }
    case "reply": {
      const to = hub.visitors.get(post.to);
      if (!to) return "They've left";
      to.send("reply", { from: v.id, name: v.name, kind: post.kind, accept: !!post.accept });
      return null;
    }
    case "unfollow": {
      hub.visitors.get(post.to)?.send("unfollow", { from: v.id, name: v.name });
      return null;
    }
  }
}
