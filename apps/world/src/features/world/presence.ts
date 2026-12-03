"use client";

import { useEffect } from "react";

import { sound } from "./sound";
import { live, type FollowRequest, type Message, useWorld, type Visitor } from "./store";

/**
 * The live connection, in the browser: one stream of events from the server (who else is here,
 * messages, follow requests) and small posts back (where this visitor is, what they say). Nothing
 * is stored anywhere; it's all gone when the page closes.
 */

type Post =
  | { type: "move"; x: number; z: number; y: number; heading: number; gait: string; place: string }
  | { type: "say"; to: string; text: string }
  | { type: "follow"; to: string; kind: "follow" | "lead" }
  | { type: "reply"; to: string; kind: "follow" | "lead"; accept: boolean }
  | { type: "unfollow"; to: string };

let connection: { id: string; token: string } | null = null;

/** Sends one post on the live connection (dropped quietly while it's not connected). */
export async function send(post: Post) {
  if (!connection) return;
  await fetch("/api/presence", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...connection, post }),
  }).catch(() => undefined);
}

/** What the player is doing, for the others to see (set by the player each frame). */
export const presenceState = { gait: "Idle" };

/** Say something to a visitor. */
export const say = (to: string, text: string) => send({ type: "say", to, text });
/** Ask to follow a visitor (`follow`), or ask them to follow you (`lead`). */
export const askFollow = (to: string, kind: "follow" | "lead") =>
  send({ type: "follow", to, kind });

/** Answer a request: accepting `follow` lets them follow you; accepting `lead` follows them. */
export function answer(request: FollowRequest, accept: boolean) {
  const state = useWorld.getState();
  state.dropRequest(request.from);
  void send({ type: "reply", to: request.from, kind: request.kind, accept });
  if (!accept) return;
  if (request.kind === "lead") follow({ id: request.from, name: request.name });
  else
    state.setFollowers([
      ...state.followers.filter((f) => f.id !== request.from),
      { id: request.from, name: request.name },
    ]);
}

/** Following locks building for both sides: any build in progress is closed (it's saved). */
function endBuilding() {
  const state = useWorld.getState();
  if (state.buildPlot === null && state.buildSub === null) return;
  state.stopBuild(true);
  state.warn("Building closed: it's locked while following.");
}

/** Start walking behind a visitor (telling whoever was being followed before). */
function follow(visitor: Visitor) {
  endBuilding();
  const state = useWorld.getState();
  if (state.following && state.following.id !== visitor.id)
    void send({ type: "unfollow", to: state.following.id });
  state.setFollowing(visitor);
  state.walk(null);
  sound.go();
}

/** Stop following. */
export function stopFollowing() {
  const state = useWorld.getState();
  if (!state.following) return;
  void send({ type: "unfollow", to: state.following.id });
  state.setFollowing(null);
}

/** Connects while mounted: keeps the others, chat and requests in the store up to date. */
export function usePresence(who: string | null) {
  useEffect(() => {
    // Wait to know who's visiting (signed in or a guest) before connecting.
    if (who === null) return;
    let closed = false;
    const source = new EventSource("/api/presence");
    const on = (event: string, handle: (data: never) => void) =>
      source.addEventListener(event, (e) =>
        handle(JSON.parse((e as MessageEvent<string>).data) as never),
      );

    on("hello", (me: { id: string; token: string; name: string }) => {
      connection = { id: me.id, token: me.token };
      useWorld.getState().setSelf({ id: me.id, name: me.name });
    });

    // Where everyone else in the same place is, several times a second.
    on("world", (rows: [string, string, number, number, number, number, string][]) => {
      const seen = new Set<string>();
      for (const [id, name, x, z, y, heading, gait] of rows) {
        seen.add(id);
        const o = live.others.get(id);
        if (o) {
          if (o.tx !== x || o.tz !== z) o.movedAt = performance.now();
          Object.assign(o, { name, tx: x, tz: z, ty: y, th: heading, gait });
        } else
          live.others.set(id, { name, x, z, y, heading, gait, tx: x, tz: z, ty: y, th: heading });
      }
      for (const id of live.others.keys()) if (!seen.has(id)) live.others.delete(id);
      // The HUD only re-renders when someone arrives, leaves or changes name.
      const state = useWorld.getState();
      const list = rows.map(([id, name]) => ({ id, name }));
      const same =
        list.length === state.others.length &&
        list.every((v, i) => v.id === state.others[i]?.id && v.name === state.others[i]?.name);
      if (!same) state.setOthers(list);
      // Following goes on when the one followed goes elsewhere: the follower goes there too (see
      // "places"). It ends only when either stops it, or one of them leaves the world.
    });

    // Where everyone is: a follower goes into the plot the one they follow went into, and back
    // out when they come out.
    on("places", (places: Record<string, string>) => {
      live.places = places;
      const state = useWorld.getState();
      const leader = state.following ? places[state.following.id] : undefined;
      if (!leader) return;
      const mine = state.inside === null ? "settlement" : `plot-${state.inside}`;
      if (leader === mine) return;
      const plot = /^plot-(\d+)$/.exec(leader);
      if (plot) state.enterPlot(Number(plot[1]));
      else state.leavePlot();
    });

    on("say", (message: Message) => {
      useWorld.getState().addMessage(message);
      if (message.from !== connection?.id) sound.click();
    });
    on("follow", (request: Omit<FollowRequest, "at">) => {
      useWorld.getState().addRequest({ ...request, at: Date.now() });
      sound.go();
    });
    on(
      "reply",
      (reply: { from: string; name: string; kind: "follow" | "lead"; accept: boolean }) => {
        const state = useWorld.getState();
        if (!reply.accept) {
          state.addMessage({
            from: reply.from,
            name: reply.name,
            to: connection?.id ?? "",
            toName: "you",
            text: reply.kind === "follow" ? "said no to being followed" : "didn't want to follow",
            at: Date.now(),
          });
          return;
        }
        // They accepted our request to follow them, or to be followed by them.
        if (reply.kind === "follow") follow({ id: reply.from, name: reply.name });
        else
          state.setFollowers([
            ...state.followers.filter((f) => f.id !== reply.from),
            { id: reply.from, name: reply.name },
          ]);
      },
    );
    on("unfollow", (who: { from: string }) => {
      const state = useWorld.getState();
      state.setFollowers(state.followers.filter((f) => f.id !== who.from));
      if (state.following?.id === who.from) state.setFollowing(null);
    });
    on("gone", (who: { id: string }) => {
      const state = useWorld.getState();
      live.others.delete(who.id);
      state.setFollowers(state.followers.filter((f) => f.id !== who.id));
      state.dropRequest(who.id);
      if (state.following?.id === who.id) state.setFollowing(null);
      if (state.visitor === who.id) state.openVisitor(null);
    });
    source.onerror = () => {
      // The browser reconnects on its own; a new stream brings a new identity.
      connection = null;
    };

    // Tell the others where we are: 8 times a second while moving, every few seconds when not.
    let last = "";
    let quiet = 0;
    const timer = setInterval(() => {
      if (closed || !connection) return;
      const p = live.player;
      const { inside } = useWorld.getState();
      const move = {
        type: "move" as const,
        x: +p.x.toFixed(2),
        z: +p.z.toFixed(2),
        y: +p.y.toFixed(2),
        heading: +p.heading.toFixed(2),
        gait: presenceState.gait,
        place: inside === null ? "settlement" : `plot-${inside}`,
      };
      const now = JSON.stringify(move);
      quiet++;
      if (now === last && quiet < 24) return;
      last = now;
      quiet = 0;
      void send(move);
    }, 125);

    // Walking up to someone (within 2 m) opens their card, once per approach: it stays open
    // until closed, and opens again only after moving away (over 4 m) and coming back.
    const met = new Set<string>();
    const near = setInterval(() => {
      const state = useWorld.getState();
      const p = live.player;
      for (const [id, o] of live.others) {
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (d > 4) met.delete(id);
        else if (d <= 2 && !met.has(id)) {
          met.add(id);
          if (state.visitor === null && state.buildPlot === null && state.buildSub === null)
            state.openVisitor(id, false);
        }
      }
      for (const id of met) if (!live.others.has(id)) met.delete(id);
    }, 250);

    return () => {
      closed = true;
      clearInterval(near);
      clearInterval(timer);
      source.close();
      connection = null;
      live.others.clear();
      useWorld.getState().setOthers([]);
    };
  }, [who]);
}
