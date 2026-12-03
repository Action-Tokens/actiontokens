"use client";

import { ArrowLeft, ExternalLink, Hammer, Lock } from "lucide-react";

import { SUB_COLUMNS, subplotCentre, subplotRef } from "../interior";
import { assetUrl, type Plot, shortWallet, walletUrl } from "../layout";
import { buildLocked, useWorld } from "../store";
import { leaseText, SUBPLOT_STYLE, type Subplot } from "../subplot-style";
import { HudButton, Panel } from "./panel";

/** Top left while inside a plot: the way out, what's here, and a map of the 16 subplots. */
export function InsidePanel({ plot, subplots }: { plot: Plot; subplots: Subplot[] | undefined }) {
  const leavePlot = useWorld((s) => s.leavePlot);
  const standing = useWorld((s) => s.subplot);
  const walk = useWorld((s) => s.walk);
  const counts = { kept: 0, listed: 0, reserved: 0, leased: 0 };
  for (const s of subplots ?? []) counts[s.state]++;

  return (
    <Panel className="w-[min(20rem,calc(100vw-2rem))] p-4">
      <HudButton onClick={leavePlot} className="-ml-1 px-2.5">
        <ArrowLeft className="size-4" /> Leave plot
        <kbd className="ml-1 rounded bg-white/10 px-1 font-mono text-[10px]">Esc</kbd>
      </HudButton>
      <h1 className="font-display mt-3 text-4xl leading-none tracking-wide">
        {plot.ref}
        <span className="ml-2 align-middle font-mono text-sm tracking-normal text-white/50">
          {plot.code}
        </span>
      </h1>
      <p className="mt-1 text-xs text-white/55">16 subplots · walk onto one to see it</p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {plot.owner && (
          <a
            href={walletUrl(plot.owner)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 rounded-full bg-white/8 px-2.5 py-1 font-mono text-white/80 hover:bg-white/14"
          >
            {shortWallet(plot.owner)} <ExternalLink className="size-3" />
          </a>
        )}
        <a
          href={assetUrl(plot)}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 rounded-full bg-white/8 px-2.5 py-1 text-white/80 hover:bg-white/14"
        >
          View NFT <ExternalLink className="size-3" />
        </a>
      </div>

      {/* The plot from above: row 0 at the top, like the squares in the arena */}
      <div className="mt-3 space-y-1" role="grid" aria-label="Subplots">
        {Array.from({ length: SUB_COLUMNS }, (_, row) => (
          <div key={row} className="flex gap-1" role="row">
            {Array.from({ length: SUB_COLUMNS }, (_, col) => {
              const index = row * SUB_COLUMNS + col;
              const s = subplots?.[index];
              const style = SUBPLOT_STYLE[s?.state ?? "kept"];
              return (
                <button
                  key={col}
                  type="button"
                  role="gridcell"
                  title={`${subplotRef(plot.ref, index)}: ${style.label}`}
                  onClick={() => walk([subplotCentre(index)])}
                  className={`h-9 flex-1 rounded-lg font-mono text-sm font-bold transition-transform hover:scale-105 ${
                    standing === index ? "ring-2 ring-white" : ""
                  }`}
                  style={{ background: style.colour, color: style.ink }}
                >
                  {index + 1}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        {(Object.keys(SUBPLOT_STYLE) as Subplot["state"][]).map((state) => (
          <li key={state} className="flex items-center gap-1.5 text-white/75">
            <span
              className="size-2.5 rounded-full"
              style={{ background: SUBPLOT_STYLE[state].colour }}
            />
            {SUBPLOT_STYLE[state].label}
            <span className="ml-auto font-mono text-white">{counts[state]}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Bottom right: the subplot underfoot. */
export function SubplotCard({
  subplot,
  plotRef,
  signedIn,
  onBuild,
}: {
  subplot: Subplot;
  /** The map position of the plot it's in. */
  plotRef?: string;
  signedIn: boolean;
  /** Start building on this subplot (only offered to the plot's owner). */
  onBuild?: () => void;
}) {
  const locked = useWorld(buildLocked);
  const style = SUBPLOT_STYLE[subplot.state];
  const lease = leaseText(subplot);
  return (
    <Panel className="w-[min(20rem,calc(100vw-2rem))] overflow-hidden">
      <div className="h-1.5" style={{ background: style.colour }} />
      <div className="p-4">
        <span
          className="inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
          style={{ background: style.colour, color: style.ink }}
        >
          {style.label}
        </span>
        <h2 className="font-display mt-2 text-3xl leading-none tracking-wide">
          Subplot {subplot.index + 1}
          {plotRef && (
            <span className="ml-2 align-middle font-sans text-xs tracking-normal text-white/50">
              Map {plotRef}
            </span>
          )}
        </h2>

        {subplot.state === "kept" && (
          <p className="mt-2 text-sm text-white/65">The plot&apos;s owner keeps this one.</p>
        )}

        {lease && (
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-xl bg-white/5 p-2.5">
              <dt className="text-[10px] tracking-wider text-white/50 uppercase">Lease</dt>
              <dd className="font-mono">
                {Number(subplot.lease!.price).toLocaleString()}{" "}
                {subplot.lease!.asset === "USDC" ? "USDC" : "$ACTION"}
              </dd>
            </div>
            <div className="rounded-xl bg-white/5 p-2.5">
              <dt className="text-[10px] tracking-wider text-white/50 uppercase">Term</dt>
              <dd className="font-mono">{subplot.lease!.termDays} days</dd>
            </div>
          </dl>
        )}

        {subplot.tenant && (
          <a
            href={walletUrl(subplot.tenant.wallet)}
            target="_blank"
            rel="noreferrer"
            className="mt-3 flex items-center gap-2 rounded-xl bg-white/5 p-2.5 text-sm hover:bg-white/9"
          >
            <span className="flex-1">
              <span className="block">
                {subplot.tenant.name ?? shortWallet(subplot.tenant.wallet)}
              </span>
              {subplot.tenant.endsAt && (
                <span className="block text-xs text-white/55">
                  Until {new Date(subplot.tenant.endsAt).toLocaleDateString()}
                </span>
              )}
            </span>
            <ExternalLink className="size-4 text-white/40" />
          </a>
        )}

        {subplot.state === "listed" && (
          <button
            type="button"
            disabled
            title={signedIn ? "Leasing opens soon" : "Sign in to lease"}
            className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#f2b544] text-sm font-semibold text-black disabled:opacity-60"
          >
            <Lock className="size-4" /> Lease this subplot · soon
          </button>
        )}

        {onBuild && (
          <button
            type="button"
            onClick={onBuild}
            className={`mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold ${
              locked ? "bg-white/10 text-white/55" : "bg-[#4dff2a] text-black hover:brightness-110"
            }`}
          >
            {locked ? (
              <>
                <Lock className="size-4" /> Building locked while following
              </>
            ) : (
              <>
                <Hammer className="size-4" /> Build on this subplot
                <kbd className="rounded bg-black/15 px-1 font-mono text-xs">B</kbd>
              </>
            )}
          </button>
        )}
      </div>
    </Panel>
  );
}
