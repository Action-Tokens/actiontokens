"use client";

import { Footprints, Lock, MessageCircle, Send, UserRound, Users, X } from "lucide-react";
import { useEffect, useState } from "react";

import { answer, askFollow, say, stopFollowing } from "../presence";
import { useWorld } from "../store";
import { Panel } from "./panel";

/** Quick things to say, one tap each. */
const QUICK = ["👋 Hi!", "Hello!", "Follow me!", "Nice plot!", "Thanks!"];

/**
 * The card of another visitor (opened by clicking them or their name): say something (a quick
 * one, or typed), ask to follow them, or ask them to follow you. Messages aren't stored.
 */
export function VisitorCard() {
  const visitor = useWorld((s) => s.others.find((o) => o.id === s.visitor) ?? null);
  const following = useWorld((s) => s.following);
  const openVisitor = useWorld((s) => s.openVisitor);
  const focus = useWorld((s) => s.visitorFocus);
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  if (!visitor) return null;
  const isFollowing = following?.id === visitor.id;
  const guest = visitor.name.startsWith("Guest ");

  const send = (message: string) => {
    void say(visitor.id, message);
    setText("");
  };

  return (
    <Panel className="pointer-events-auto w-[min(21rem,calc(100vw-2rem))] p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-white/10">
          <UserRound className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{visitor.name}</p>
          <p className="text-xs text-white/55">{guest ? "Visiting as a guest" : "Signed in"}</p>
        </div>
        <button
          type="button"
          onClick={() => openVisitor(null)}
          aria-label="Close"
          className="grid size-8 place-items-center rounded-full hover:bg-white/10"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => send(q)}
            className="rounded-full bg-white/8 px-2.5 py-1 text-xs hover:bg-white/16"
          >
            {q}
          </button>
        ))}
      </div>
      <form
        className="mt-2 flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          maxLength={140}
          // Opening the card to reply puts the cursor straight in the message box (but not when
          // it opened itself on walking up to someone: the keys stay for walking).
          autoFocus={focus}
          placeholder={`Message ${visitor.name}`}
          className="h-9 min-w-0 flex-1 rounded-xl bg-white/6 px-3 text-sm placeholder:text-white/40 focus:bg-white/10 focus:outline-none"
        />
        <button
          type="submit"
          aria-label="Send"
          className="grid size-9 place-items-center rounded-xl bg-[#4dff2a] text-black hover:brightness-110"
        >
          <Send className="size-4" />
        </button>
      </form>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {isFollowing ? (
          <button
            type="button"
            onClick={stopFollowing}
            className="col-span-2 h-9 rounded-xl bg-white/10 text-sm font-semibold hover:bg-white/16"
          >
            Stop following
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                void askFollow(visitor.id, "follow");
                setAsked("Asked to follow them");
              }}
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#4dff2a] text-sm font-semibold text-black hover:brightness-110"
            >
              <Footprints className="size-4" /> Follow
            </button>
            <button
              type="button"
              onClick={() => {
                void askFollow(visitor.id, "lead");
                setAsked("Asked them to follow you");
              }}
              className="h-9 rounded-xl bg-white/10 text-sm font-semibold hover:bg-white/16"
            >
              Follow me
            </button>
          </>
        )}
      </div>
      {asked && (
        <p className="mt-2 text-center text-xs text-white/60">{asked} · waiting for them</p>
      )}
    </Panel>
  );
}

/** Follow requests waiting for an answer. */
export function FollowRequests() {
  const requests = useWorld((s) => s.requests);
  if (requests.length === 0) return null;
  return (
    <div className="pointer-events-auto flex flex-col gap-2">
      {requests.map((r) => (
        <Panel
          key={r.from}
          className="animate-in fade-in slide-in-from-top-2 flex items-center gap-3 px-3 py-2.5 text-sm"
        >
          <Footprints className="size-4 shrink-0 text-[#4dff2a]" />
          <span className="min-w-0 flex-1">
            <b>{r.name}</b>{" "}
            {r.kind === "follow" ? "wants to follow you" : "asks you to follow them"}
          </span>
          <button
            type="button"
            onClick={() => answer(r, true)}
            className="rounded-lg bg-[#4dff2a] px-2.5 py-1 text-xs font-semibold text-black"
          >
            Accept
          </button>
          <button
            type="button"
            onClick={() => answer(r, false)}
            className="rounded-lg bg-white/10 px-2.5 py-1 text-xs"
          >
            No
          </button>
        </Panel>
      ))}
    </div>
  );
}

/**
 * Who's around and who's following whom, and the last few messages to or from you (they also
 * show as bubbles over the sender's head).
 */
export function SocialStatus() {
  const others = useWorld((s) => s.others);
  const following = useWorld((s) => s.following);
  const followers = useWorld((s) => s.followers);
  const self = useWorld((s) => s.self);
  const chat = useWorld((s) => s.chat);
  const openVisitor = useWorld((s) => s.openVisitor);
  const [open, setOpen] = useState(false);
  const recent = chat.slice(-5);
  // The newest message to you, shown for a while with a Reply button.
  const incoming = [...chat].reverse().find((m) => m.from !== self?.id) ?? null;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!incoming) return;
    const left = 12_000 - (Date.now() - incoming.at);
    if (left <= 0) return;
    const t = setTimeout(() => setTick((n) => n + 1), left + 50);
    return () => clearTimeout(t);
  }, [incoming]);
  const fresh = incoming && Date.now() - incoming.at < 12_000 ? incoming : null;

  return (
    <div className="pointer-events-auto flex flex-col items-start gap-2">
      <Panel className="flex items-center gap-2 px-3 py-1.5 text-xs">
        <Users className="size-3.5 text-[#4dff2a]" />
        <span>
          {others.length === 0 ? "Nobody else here" : `${others.length} here`}
          {self && <span className="text-white/45"> · you&apos;re {self.name}</span>}
        </span>
        {chat.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="ml-1 flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 hover:bg-white/16"
          >
            <MessageCircle className="size-3" /> {chat.length}
          </button>
        )}
      </Panel>
      {following && (
        <Panel className="flex items-center gap-2 px-3 py-1.5 text-xs">
          <Footprints className="size-3.5 text-[#4dff2a]" />
          Following <b>{following.name}</b>
          <Lock className="size-3 text-white/45" aria-label="Building locked" />
          <button
            type="button"
            onClick={stopFollowing}
            className="rounded-full bg-white/10 px-2 py-0.5 hover:bg-white/16"
          >
            Stop
          </button>
        </Panel>
      )}
      {followers.length > 0 && (
        <Panel className="px-3 py-1.5 text-xs">
          <b>{followers.map((f) => f.name).join(", ")}</b> {followers.length === 1 ? "is" : "are"}{" "}
          following you{" "}
          <Lock className="inline size-3 text-white/45" aria-label="Building locked" />
        </Panel>
      )}
      {fresh && !open && (
        <Panel className="animate-in fade-in slide-in-from-left-2 flex max-w-xs items-center gap-2 px-3 py-2 text-xs">
          <MessageCircle className="size-3.5 shrink-0 text-[#4dff2a]" />
          <span className="min-w-0">
            <b>{fresh.name}</b>: {fresh.text}
          </span>
          <button
            type="button"
            onClick={() => openVisitor(fresh.from)}
            className="shrink-0 rounded-full bg-[#4dff2a] px-2.5 py-0.5 font-semibold text-black"
          >
            Reply
          </button>
        </Panel>
      )}
      {open && recent.length > 0 && (
        <Panel className="flex max-w-xs flex-col gap-1 px-3 py-2 text-xs">
          {recent.map((m) => {
            const mine = m.from === self?.id;
            return (
              <div key={`${m.at}${m.from}`} className="flex items-start gap-2">
                <span className="min-w-0 flex-1">
                  <span className="text-white/50">{mine ? `You → ${m.toName}` : m.name}:</span>{" "}
                  {m.text}
                </span>
                <button
                  type="button"
                  onClick={() => openVisitor(mine ? m.to : m.from)}
                  className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold hover:bg-white/20"
                >
                  {mine ? "Open" : "Reply"}
                </button>
              </div>
            );
          })}
        </Panel>
      )}
    </div>
  );
}

/** A short warning (e.g. building is locked while following), shown for a few seconds. */
export function Notice() {
  const notice = useWorld((s) => s.notice);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setTick((n) => n + 1), 4050 - (Date.now() - notice.at));
    return () => clearTimeout(t);
  }, [notice]);
  if (!notice || Date.now() - notice.at > 4000) return null;
  return (
    <Panel
      key={notice.at}
      className="animate-in fade-in slide-in-from-top-2 pointer-events-auto flex max-w-md items-center gap-2 border border-amber-300/40 px-3 py-2 text-sm text-amber-100"
    >
      <Lock className="size-4 shrink-0 text-amber-300" />
      {notice.text}
    </Panel>
  );
}
