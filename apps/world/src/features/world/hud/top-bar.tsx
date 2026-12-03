"use client";

import {
  Moon,
  Palette,
  Search,
  Sparkles,
  Sun,
  Sunset,
  UserRound,
  Volume2,
  VolumeX,
  Waves,
  Wind,
} from "lucide-react";
import { useState } from "react";

import type { District } from "../layout";
import { setSoundOn, useSoundOn } from "../sound";
import { type TimeMode, useWorld } from "../store";
import { HudButton, Panel } from "./panel";
import { WalletButton } from "./wallet-button";

const TIMES: { id: TimeMode; label: string; icon: typeof Sun }[] = [
  { id: "live", label: "Your time", icon: Sparkles },
  { id: "day", label: "Day", icon: Sun },
  { id: "sunset", label: "Sunset", icon: Sunset },
  { id: "night", label: "Night", icon: Moon },
];

/**
 * Top left: just the name, small, so the world stays in view. The numbers live on the full map
 * (M); "Preview" says when the plots are made up.
 */
export function BrandCard({ demo }: { demo: boolean }) {
  return (
    <Panel className="flex items-center gap-2 rounded-full px-3 py-1.5">
      <span className="size-2 rounded-full bg-[#4dff2a] shadow-[0_0_10px_#4dff2a]" />
      <h1 className="font-display text-base leading-none tracking-wider uppercase">Actionverse</h1>
      {demo && (
        <span
          title="These plots are made-up preview data"
          className="rounded-full border border-amber-300/40 px-1.5 py-px text-[9px] font-semibold tracking-wider text-amber-200 uppercase"
        >
          Preview
        </span>
      )}
    </Panel>
  );
}

/** Top right: find a plot, the hour, and how buildings are coloured. */
export function Toolbar({
  district,
  signedIn,
  onGoTo,
}: {
  district: District;
  signedIn: boolean;
  onGoTo: (number: number) => void;
}) {
  const {
    timeMode,
    setTimeMode,
    weather,
    toggleWeather,
    ownerColours,
    toggleOwnerColours,
    highlightMine,
    toggleHighlightMine,
  } = useWorld();
  const soundOn = useSoundOn();
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  const go = () => {
    // A map position ("3, -5"), a plot code ("PLOT00073") or a plot number ("73").
    const text = query.trim().toUpperCase();
    const at = /^\(?\s*(-?\d+)\s*,\s*(-?\d+)\s*\)?$/.exec(text);
    const byRef = at
      ? district.plots.find((p) => p.gridX === Number(at[1]) && p.gridY === Number(at[2]))
      : undefined;
    const number = Number(text.replace(/\D/g, ""));
    const plot = byRef ?? district.plots.find((p) => p.number === number);
    if (!plot) {
      setError(query.trim() ? `No plot ${query.trim()}` : null);
      return;
    }
    setError(null);
    setQuery("");
    onGoTo(plot.number);
  };

  return (
    <div className="flex flex-col items-end gap-2">
      <Panel className="flex items-center gap-1 p-1.5">
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            go();
          }}
        >
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-white/45" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Go to 3,-5 or plot #"
            aria-label="Go to a plot by map position or number"
            className="h-9 w-36 rounded-xl bg-white/6 pr-2 pl-8 text-sm text-white placeholder:text-white/40 focus:bg-white/10 focus:outline-none sm:w-44"
          />
        </form>
        <HudButton
          active={ownerColours}
          onClick={toggleOwnerColours}
          aria-pressed={ownerColours}
          title="Colour buildings by owner"
        >
          <Palette className="size-4" />
          <span className="hidden md:inline">Owners</span>
        </HudButton>
        {signedIn && (
          <HudButton
            active={highlightMine}
            onClick={toggleHighlightMine}
            aria-pressed={highlightMine}
            title="Show only your plots"
          >
            <UserRound className="size-4" />
            <span className="hidden md:inline">Mine</span>
          </HudButton>
        )}
        <HudButton
          active={false}
          onClick={() => setSoundOn(!soundOn)}
          aria-pressed={soundOn}
          aria-label={soundOn ? "Turn sound off" : "Turn sound on"}
          title={soundOn ? "Sound on" : "Sound off"}
          className="px-2.5"
        >
          {soundOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4 text-white/50" />}
        </HudButton>
        <WalletButton />
      </Panel>
      {error && <Panel className="px-3 py-1.5 text-xs text-amber-200">{error}</Panel>}
      <Panel className="flex gap-1 p-1.5">
        {TIMES.map(({ id, label, icon: Icon }) => (
          <HudButton
            key={id}
            active={timeMode === id}
            aria-pressed={timeMode === id}
            onClick={() => setTimeMode(id)}
            title={label}
            className="px-2.5"
          >
            <Icon className="size-4" />
            <span className="sr-only">{label}</span>
          </HudButton>
        ))}
        <span className="mx-0.5 w-px self-stretch bg-white/10" />
        {(
          [
            { id: "waves", label: "Sand waves", icon: Waves },
            { id: "storm", label: "Sandstorm", icon: Wind },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <HudButton
            key={id}
            active={weather === id}
            aria-pressed={weather === id}
            onClick={() => toggleWeather(id)}
            title={weather === id ? `Stop the ${label.toLowerCase()}` : label}
            className="px-2.5"
          >
            <Icon className="size-4" />
            <span className="sr-only">{label}</span>
          </HudButton>
        ))}
      </Panel>
    </div>
  );
}
