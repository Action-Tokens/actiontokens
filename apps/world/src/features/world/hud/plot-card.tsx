"use client";

import { ExternalLink, MapPin, Navigation, Rocket, X } from "lucide-react";

import { assetUrl, type Plot, shortWallet, toWorld, walletUrl } from "../layout";
import { placesOf } from "../regions";
import { useWorld } from "../store";
import { Panel } from "./panel";

const STATE_TEXT: Record<Plot["state"], { label: string; tone: string }> = {
  owned: { label: "Owned", tone: "bg-sky-400/15 text-sky-200" },
  unclaimed: { label: "Free to claim", tone: "bg-[#4dff2a]/15 text-[#7dff63]" },
  unissued: { label: "Not issued yet", tone: "bg-white/10 text-white/70" },
  unresolved: { label: "Owner unknown", tone: "bg-amber-400/15 text-amber-200" },
};

/** The selected plot: its NFT, who holds it, and a way to walk there. */
export function PlotCard({
  plot,
  me,
  onWalk,
  onTravel,
}: {
  plot: Plot;
  me: string | null;
  onWalk: (plot: Plot) => void;
  onTravel: (plot: Plot) => void;
}) {
  const select = useWorld((s) => s.select);
  const state = STATE_TEXT[plot.state];
  const mine = !!me && plot.owner === me;

  return (
    <Panel className="w-[min(22rem,calc(100vw-2rem))] overflow-hidden">
      <div className="relative bg-gradient-to-br from-white/8 to-transparent p-4">
        <button
          type="button"
          onClick={() => select(null)}
          aria-label="Close"
          className="absolute top-3 right-3 grid size-8 place-items-center rounded-full bg-white/8 text-white/70 hover:bg-white/15 hover:text-white"
        >
          <X className="size-4" />
        </button>
        <span
          className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${state.tone}`}
        >
          {mine ? "Your plot" : state.label}
        </span>
        <h2 className="font-display mt-2 text-4xl leading-none tracking-wide">
          {plot.ref}
          <span className="ml-2 align-middle font-mono text-sm tracking-normal text-white/50">
            {plot.code}
          </span>
        </h2>
        <p className="mt-1 flex items-center gap-1 text-xs text-white/55">
          <MapPin className="size-3.5" /> {placeLine(plot)}
        </p>
      </div>

      <div className="space-y-3 p-4 pt-2">
        {plot.owner ? (
          <a
            href={walletUrl(plot.owner)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-3 rounded-xl bg-white/5 p-3 hover:bg-white/9"
          >
            <span
              className="grid size-10 place-items-center rounded-full font-mono text-xs font-bold text-black"
              style={{
                background: ["#7dd3fc", "#a7f3d0", "#fcd34d", "#f9a8d4", "#c4b5fd", "#fdba74"][
                  plot.hue
                ],
              }}
            >
              {plot.owner.slice(1, 3)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-sm">{shortWallet(plot.owner)}</span>
              <span className="block text-xs text-white/55">
                Holds {plot.ownerPlots} {plot.ownerPlots === 1 ? "plot" : "plots"}
              </span>
            </span>
            <ExternalLink className="size-4 text-white/40" />
          </a>
        ) : (
          <p className="rounded-xl bg-white/5 p-3 text-sm text-white/70">
            {plot.state === "unclaimed"
              ? "Nobody holds this plot yet. It still sits in the project's wallet."
              : "This plot's owner couldn't be read from Stellar yet."}
          </p>
        )}

        <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
          <button
            type="button"
            onClick={() => onWalk(plot)}
            title="Walk there by street"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#4dff2a] text-sm font-semibold text-black hover:brightness-110"
          >
            <Navigation className="size-4" /> Walk here
          </button>
          <button
            type="button"
            onClick={() => onTravel(plot)}
            title="Go there at once"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-white/10 text-sm font-medium hover:bg-white/16"
          >
            <Rocket className="size-4" /> Travel
          </button>
          <a
            href={assetUrl(plot)}
            target="_blank"
            rel="noreferrer"
            aria-label="View the NFT"
            title="View the NFT"
            className="grid size-10 place-items-center rounded-xl bg-white/8 hover:bg-white/14"
          >
            <ExternalLink className="size-4" />
          </a>
        </div>
      </div>
    </Panel>
  );
}

/** Where "Walk here" puts the player: on the plot's hexagon, so its prompt appears. */
export function spotOn(plot: Plot) {
  return toWorld(plot.gridX, plot.gridY);
}

const placeLine = (plot: Plot) => {
  const p = placesOf(plot.gridX, plot.gridY);
  return `${p.local.name} · ${p.city.name}`;
};
