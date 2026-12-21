"use client";

import {
  ChevronRight,
  Pencil,
  Coins,
  Footprints,
  Frame,
  LogOut,
  Vibrate,
  Volume2,
  Wallet,
  Zap,
  Users,
  Snowflake,
} from "lucide-react";
import {
  setHolidayEffectsEnabled,
  useHolidayEffectsEnabled,
  useHolidaySeason,
} from "@actiontokens/ui/components/holiday-effects";
import { motion } from "framer-motion";
import Link from "next/link";
import { TOKEN_CODE } from "~/lib/market";
import { useQueryParams, useRouter } from "~/lib/navigation";
import { useEffect, useRef, useState } from "react";

import { HoloCard } from "~/components/cards/HoloCard";
import {
  DELETE_INFO_ID,
  DeleteAccountDetails,
  DeleteAccountInfo,
} from "~/components/profile/DeleteAccountInfo";
import { DeleteAccountPanel } from "~/components/profile/DeleteAccountPanel";
import { EditProfileSheet } from "~/components/profile/EditProfileSheet";
import { WalletAddress } from "~/components/profile/WalletAddress";
import { ThemeSetting } from "~/components/profile/ThemeSetting";
import { MuralPackSettings } from "~/components/murals/MuralPackSettings";
import { Skeleton } from "~/components/ui/Skeleton";
import { AppShell, BackButton } from "~/components/shell/AppShell";
import { ArButton, ArLinkButton } from "~/components/ui/ArButton";
import { StatBlock } from "~/components/ui/Badges";
import { CHIME_NOTE_MS, useFeedback, type FeedbackReport } from "~/lib/ar/feedback";
import { RARITY_META, RARITY_ORDER } from "@actiontokens/ar-core/ar/rarity";
import { type MuralLayer, useMuralLayer } from "~/lib/ar/mural-layer";
import { useAuth, useSettings } from "~/lib/ar/store";
import { api } from "~/trpc/react";
import type { ArSettings } from "@actiontokens/ar-core/ar/types";
import { useDragScroll } from "~/lib/ar/useDragScroll";
import { useArtists, useCollectedPinsQuery } from "~/lib/ar/usePins";
import { site } from "@actiontokens/ar-core/site";
import { cn } from "@actiontokens/ui/lib/cn";
import { UnitsChoice } from "~/components/profile/UnitsChoice";

/**
 * Hides the "Test feedback" row without removing it — flip back to `true`
 * to bring it back. Built for verifying Haptics/Sound actually fire (both
 * fail silently otherwise, and iOS has no Vibration API at all), not
 * something a viewer needs to see on every visit to Settings.
 */
const SHOW_FEEDBACK_TEST = false;

const MURAL_OPTIONS: { value: MuralLayer; label: string; body: string }[] = [
  { value: "all", label: "All", body: "Every mural on the map, unverified ones included." },
  { value: "verified", label: "Verified", body: "Only murals that have been verified." },
  { value: "off", label: "Off", body: "No murals on the map." },
];

const TOGGLES: {
  key: keyof ArSettings;
  icon: typeof Zap;
  title: string;
  body: string;
}[] = [
  {
    key: "autoCollect",
    icon: Zap,
    title: "Auto-collect",
    body: "Claim eligible drops as you walk past them, without opening AR.",
  },
  {
    key: "followingOnly",
    icon: Users,
    title: "Following only",
    body: "Hide drops from organizations you don't follow. Quieter map, fewer pins.",
  },
  {
    key: "haptics",
    icon: Vibrate,
    title: "Haptics",
    body: "A short buzz on capture and when a pin comes into range.",
  },
  {
    key: "sound",
    icon: Volume2,
    title: "Sound",
    body: "Capture chimes and rarity stings.",
  },
];

/**
 * ── /profile ───────────────────────────────────────────────────────────────
 *
 * Signed out, this is a pitch rather than a wall: it shows exactly what an
 * account gets you, in the app's own vocabulary, with the sign-in as the only
 * thing to press.
 *
 * Signed in, it's identity, totals, a rarity breakdown of the binder, and the
 * settings — with auto-collect first, because it's the only setting that
 * changes what the app does while your phone is in your pocket.
 */
export default function ProfileScreen() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const signOut = useAuth((s) => s.signOut);
  const requireAuth = useAuth((s) => s.requireAuth);
  const settings = useSettings();

  const recentRailRef = useDragScroll<HTMLDivElement>();

  // The latest six cards, plus facets that count the whole collection.
  const latest = useCollectedPinsQuery({
    enabled: Boolean(user),
    rarity: "all",
    query: "",
    sort: "newest",
    pageSize: 6,
  });
  const pinsLoading = latest.isLoading;
  const collected = latest.pins;
  const total = latest.facets?.total ?? 0;
  const me = api.account.me.useQuery(undefined, { enabled: Boolean(user), staleTime: 30_000 });
  const coins = api.coin.balance.useQuery(undefined, { enabled: Boolean(user), staleTime: 30_000 });

  const artists = useArtists();
  const following = artists.filter((b) => b.followed).length;

  const [editing, setEditing] = useState(false);

  // `/profile?delete=1` (where /delete-account leads) goes straight to the
  // steps when signed out, and to the open panel once signed in.
  const askedToDelete = Boolean(useQueryParams().query.delete);

  if (!user)
    return <SignedOut onSignIn={() => requireAuth("profile")} showDeletion={askedToDelete} />;

  return (
    <AppShell tabs={false}>
      <div className="ar-scroll h-full">
        {/* ── Hero: cover, avatar, name, and the two balances ───────── */}
        <div className="relative">
          <div className="relative h-[216px] overflow-hidden border-b-[3px] border-[hsl(var(--st-line)/0.9)]">
            {me.data?.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={me.data.coverUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="from-ar-accent/70 via-ar-accent/25 to-ar-surface-2 h-full w-full bg-linear-to-br" />
            )}
            <div className="st-halftone absolute inset-0 opacity-60" />
            <div className="from-ar-void/60 absolute inset-0 bg-linear-to-b to-transparent" />
            <div
              className="absolute inset-x-0 top-0 flex items-center justify-between px-4"
              style={{ paddingTop: "calc(var(--ar-top-inset) + 14px)" }}
            >
              <BackButton />
              <span className="st-green font-display -rotate-2 px-2 pt-[4px] pb-[2px] text-[13px] leading-none tracking-[0.08em] uppercase shadow-[2px_2px_0_0_hsl(var(--st-ink))]">
                Your account
              </span>
            </div>
          </div>

          <div className="relative -mt-12 flex items-start gap-3.5 px-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={me.data?.avatarUrl ?? user.avatarUrl}
              alt=""
              className="st-tilt-l h-[92px] w-[92px] shrink-0 rounded-[24px] border-[3px] border-[hsl(var(--st-ink))] object-cover shadow-[4px_4px_0_0_hsl(var(--st-pop))]"
            />
            <div className="mt-14 min-w-0 flex-1">
              <h1 className="font-display text-ar-text truncate text-[30px] leading-[0.95] uppercase">
                {me.data?.displayName ?? me.data?.username ?? user.name}
              </h1>
              <p className="font-hud text-ar-dim mt-1 text-[11px] tracking-[0.14em] uppercase">
                @{me.data?.username ?? user.handle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="st-green font-hud mt-14 flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-[11px] font-semibold tracking-[0.1em] uppercase shadow-[2px_2px_0_0_hsl(var(--st-ink))] active:translate-x-px active:translate-y-px active:shadow-none"
            >
              <Pencil size={13} strokeWidth={2.6} />
              Edit
            </button>
          </div>

          {me.data?.bio && (
            <p className="text-ar-dim mx-5 mt-3 text-[13px] leading-relaxed">{me.data.bio}</p>
          )}

          <WalletAddress address={me.data?.walletAddress ?? user.pubkey} className="mx-5 mt-3" />

          <div className="mx-5 mt-4 grid grid-cols-2 gap-3">
            <div
              title={me.data ? `${me.data.balances.XLM} XLM · ${me.data.balances.USDC} USDC` : ""}
              className="st-green rounded-ar px-3.5 py-3"
            >
              <p className="font-hud flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] uppercase">
                <Wallet size={11} strokeWidth={2.6} />
                {TOKEN_CODE} balance
              </p>
              {me.isLoading ? (
                <Skeleton className="mt-1.5 h-[30px] w-24" rounded="rounded-[4px]" />
              ) : me.isError || !me.data ? (
                <p className="font-hud mt-1.5 text-[13px] font-bold">Couldn&rsquo;t load</p>
              ) : (
                <p className="font-display mt-1 text-[34px] leading-none tabular-nums">
                  {Number(me.data.balances.ACTION).toLocaleString(undefined, {
                    maximumFractionDigits: 2,
                  })}
                </p>
              )}
            </div>
            {/* Mural Coins are off chain, so they get their own tile and never read as the same number. */}
            <Link href="/coins" className="st-paper rounded-ar relative block px-3.5 py-3">
              <p className="font-hud flex items-center gap-1.5 text-[10px] font-semibold tracking-[0.16em] uppercase">
                <Coins size={11} strokeWidth={2.6} />
                {site.coinName}
              </p>
              <p className="font-display mt-1 text-[34px] leading-none tabular-nums">
                {(coins.data?.balance ?? 0).toLocaleString()}
              </p>
              <ChevronRight size={16} strokeWidth={2.6} className="absolute right-2.5 bottom-3" />
            </Link>
          </div>
        </div>

        {/* ── Totals ───────────────────────────────────────────────── */}
        <div className="ar-bevel rounded-ar mx-5 mt-3 flex items-center justify-around py-3">
          <StatBlock label="Collectibles" value={total} accent />
          <span className="bg-ar-line h-8 w-px" />
          <StatBlock label="Following" value={following} />
          <span className="bg-ar-line h-8 w-px" />
          <StatBlock label="Orgs" value={latest.facets?.artists ?? 0} />
        </div>

        {/* ── Rarity breakdown ─────────────────────────────────────── */}
        <section className="mt-5 px-5">
          <h2 className="font-hud text-ar-faint mb-2.5 text-[9.5px] font-semibold tracking-[0.24em] uppercase">
            Collection breakdown
          </h2>
          <div className="ar-bevel rounded-ar space-y-2.5 p-3.5">
            {RARITY_ORDER.map((r) => {
              const n = latest.facets?.counts[r] ?? 0;
              const pct = total ? (n / total) * 100 : 0;
              const meta = RARITY_META[r];
              return (
                <div key={r} className="flex items-center gap-2.5">
                  <span
                    className="font-hud w-[68px] shrink-0 text-[9.5px] font-bold tracking-[0.12em] uppercase"
                    style={{ color: `hsl(${meta.hsl})` }}
                  >
                    {meta.label}
                  </span>
                  <div className="bg-ar-surface-3 h-[5px] flex-1 overflow-hidden rounded-full">
                    <div
                      className="h-full rounded-full transition-[width] duration-500"
                      style={{
                        width: `${pct}%`,
                        background: `hsl(${meta.hsl})`,
                        boxShadow: `0 0 10px hsl(${meta.hsl}/0.85)`,
                      }}
                    />
                  </div>
                  <span className="font-hud text-ar-dim w-5 shrink-0 text-right text-[11px] font-bold tabular-nums">
                    {pinsLoading ? "" : n}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* ── Recent ───────────────────────────────────────────────── */}
        {pinsLoading && (
          <section className="mt-5" role="status" aria-label="Loading recent finds">
            <div className="flex items-baseline justify-between px-5">
              <h2 className="font-hud text-ar-faint text-[9.5px] font-semibold tracking-[0.24em] uppercase">
                Latest finds
              </h2>
            </div>
            <div className="ar-scroll-x mt-2 flex gap-3.5 px-5 pb-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="card-rail-item">
                  {/* 5/7 matches the card's own aspect, so the real card
                      doesn't resize the rail when it replaces this. */}
                  <Skeleton className="aspect-[5/7] w-full" rounded="rounded-ar-lg" />
                </div>
              ))}
            </div>
          </section>
        )}

        {!pinsLoading && collected.length > 0 && (
          <section className="mt-5">
            <div className="flex items-baseline justify-between px-5">
              <h2 className="font-hud text-ar-faint text-[9.5px] font-semibold tracking-[0.24em] uppercase">
                Latest finds
              </h2>
              <ArLinkButton href="/collection" variant="ghost" size="sm">
                See all
              </ArLinkButton>
            </div>
            <div ref={recentRailRef} className="ar-scroll-x mt-2 flex gap-3.5 px-5 pb-2">
              {collected.slice(0, 6).map((pin) => (
                <div key={pin.id} className="card-rail-item">
                  <HoloCard pin={pin} onClick={() => void router.push(`/collection/${pin.id}`)} />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Settings ─────────────────────────────────────────────── */}
        <section className="mt-5 px-5">
          <h2 className="font-hud text-ar-faint mb-2.5 text-[9.5px] font-semibold tracking-[0.24em] uppercase">
            Settings
          </h2>
          <div className="ar-bevel divide-ar-line rounded-ar divide-y">
            {TOGGLES.map(({ key, icon: Icon, title, body }) => {
              const on = Boolean(settings[key]);
              return (
                <button
                  key={key}
                  onClick={() => settings.toggle(key)}
                  aria-pressed={on}
                  className="flex w-full items-start gap-3 p-3.5 text-left"
                >
                  <span
                    className={cn(
                      "mt-[1px] flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border transition-colors",
                      on
                        ? "border-ar-accent/50 bg-ar-accent/14 text-ar-accent-hot"
                        : "border-ar-line text-ar-faint bg-white/[0.04]",
                    )}
                  >
                    <Icon size={15} strokeWidth={2.2} />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="font-hud text-ar-text block text-[12.5px] font-bold tracking-[0.1em] uppercase">
                      {title}
                    </span>
                    <span className="text-ar-faint mt-1 block text-[11.5px] leading-relaxed">
                      {body}
                    </span>
                  </span>

                  <Switch on={on} />
                </button>
              );
            })}

            <ThemeSetting />

            <HolidaySetting />

            <UnitsChoice />

            <MuralLayerSetting />

            {SHOW_FEEDBACK_TEST && <FeedbackTest />}
          </div>
        </section>

        {/* ── Mural pack ───────────────────────────────────────────── */}
        <section className="mx-5 mt-4">
          <p className="font-hud text-ar-faint mb-2 text-[10px] font-semibold tracking-[0.28em] uppercase">
            Downloads
          </p>
          <MuralPackSettings />
        </section>

        <div className="px-5 pt-4 pb-8">
          <ArButton variant="ghost" size="md" block icon={LogOut} onClick={signOut}>
            Sign out
          </ArButton>
          <div className="mt-2 space-y-2">
            <DeleteAccountPanel startOpen={askedToDelete} />
            <DeleteAccountDetails />
          </div>
        </div>
      </div>
      <EditProfileSheet open={editing} onClose={() => setEditing(false)} />
    </AppShell>
  );
}

/**
 * ── FeedbackTest ───────────────────────────────────────────────────────────
 *
 * A row in the settings card that actually fires Haptics and Sound once, on
 * demand, instead of asking someone to go find a pin to capture.
 *
 * Exists because both channels fail *invisibly*. A muted phone, a suspended
 * `AudioContext`, and a genuinely broken setting all produce the same
 * symptom — silence — and iOS Safari has no Vibration API at all, so Haptics
 * does nothing there by design, not by bug. "Press test and see" isn't
 * enough on its own to tell those apart, which is why `feedback.test()`
 * returns a real `FeedbackReport` and this renders it rather than just
 * trusting that something happened.
 *
 * The bar visualiser is timed off `CHIME_NOTE_MS`, the same constant the
 * chime itself is built from, so the lights are a real readout of what's
 * playing rather than a decorative loop that happens to look close.
 */
function FeedbackTest() {
  const feedback = useFeedback();
  const [report, setReport] = useState<FeedbackReport | null>(null);
  const [activeNote, setActiveNote] = useState(-1);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const run = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setActiveNote(-1);

    // Epic's four-note chime exercises the visualiser fully without being the
    // longest (mythic) or shortest (common) case.
    const result = feedback.test("epic");
    setReport(result);

    for (let i = 0; i < result.notes; i++) {
      timers.current.push(setTimeout(() => setActiveNote(i), i * CHIME_NOTE_MS));
    }
    timers.current.push(setTimeout(() => setActiveNote(-1), result.notes * CHIME_NOTE_MS + 280));
  };

  return (
    <div className="p-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <span className="font-hud text-ar-text block text-[12.5px] font-bold tracking-[0.1em] uppercase">
            Test feedback
          </span>
          <span className="text-ar-faint mt-1 block text-[11.5px] leading-relaxed">
            Hear the capture chime and feel the buzz, right now.
          </span>
        </div>

        <button onClick={run} className="ar-key shrink-0 rounded-full px-4 py-2">
          <span className="font-hud text-ar-text text-[10.5px] font-bold tracking-[0.12em] uppercase">
            Test
          </span>
        </button>
      </div>

      {/* Bar visualiser — lights in step with the chime's own notes. */}
      <div className="mt-3 flex h-6 items-end gap-1.5" aria-hidden>
        {Array.from({ length: 4 }).map((_, i) => (
          <motion.span
            key={i}
            animate={{
              height: activeNote === i ? "100%" : "35%",
              opacity: activeNote === i ? 1 : 0.35,
            }}
            transition={{ duration: 0.09 }}
            className="bg-ar-accent-hot w-2 rounded-full"
            style={{
              boxShadow: activeNote === i ? "0 0 10px hsl(var(--ar-accent)/0.9)" : undefined,
            }}
          />
        ))}
      </div>

      {report && <FeedbackReadout report={report} />}
    </div>
  );
}

/** What the last test actually did — reads honestly, not just "done". */
function FeedbackReadout({ report }: { report: FeedbackReport }) {
  const soundLine = !report.soundEnabled
    ? "Sound is off"
    : report.audio === "unsupported"
      ? "No audio support in this browser"
      : report.audio === "suspended"
        ? "Blocked — tap Test again"
        : "Sound played";

  const soundOk = report.soundEnabled && report.audio === "running";

  const hapticsLine = !report.hapticsEnabled
    ? "Haptics is off"
    : !report.hapticsSupported
      ? "Not supported on this device"
      : "Buzzed";

  const hapticsOk = report.hapticsEnabled && report.hapticsSupported;

  return (
    <dl className="border-ar-line mt-3 space-y-1.5 border-t pt-3">
      <ReadoutRow label="Sound" ok={soundOk} value={soundLine} />
      <ReadoutRow label="Haptics" ok={hapticsOk} value={hapticsLine} />
    </dl>
  );
}

function ReadoutRow({ label, ok, value }: { label: string; ok: boolean; value: string }) {
  return (
    <div className="flex items-center justify-between text-[11px]">
      <dt className="font-hud text-ar-faint font-semibold tracking-[0.1em] uppercase">{label}</dt>
      <dd className={cn("font-medium", ok ? "text-ar-accent-hot" : "text-ar-dim")}>{value}</dd>
    </div>
  );
}

/** Holiday decorations (snow, lights, Santa) on or off; shown only in the season. Saved on this device. */
function HolidaySetting() {
  const on = useHolidayEffectsEnabled();
  const inSeason = useHolidaySeason();
  if (!inSeason) return null;
  return (
    <button
      type="button"
      onClick={() => setHolidayEffectsEnabled(!on)}
      aria-pressed={on}
      className="flex w-full items-start gap-3 p-3.5 text-left"
    >
      <span
        className={cn(
          "mt-[1px] flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border transition-colors",
          on
            ? "border-ar-accent/50 bg-ar-accent/14 text-ar-accent-hot"
            : "border-ar-line text-ar-faint bg-white/[0.04]",
        )}
      >
        <Snowflake size={15} strokeWidth={2.2} />
      </span>

      <span className="min-w-0 flex-1">
        <span className="font-hud text-ar-text block text-[12.5px] font-bold tracking-[0.1em] uppercase">
          Holiday decorations
        </span>
        <span className="text-ar-faint mt-1 block text-[11.5px] leading-relaxed">
          Snow, twinkling lights and Santa&apos;s sleigh over the app, until 6 January.
        </span>
      </span>

      <Switch on={on} />
    </button>
  );
}

function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "mt-[3px] flex h-[24px] w-[42px] shrink-0 items-center rounded-full border p-[2px] transition-colors",
        on ? "border-ar-accent/60 bg-ar-accent/25" : "border-ar-line bg-ar-surface-3",
      )}
    >
      <span
        className={cn(
          "h-[18px] w-[18px] rounded-full transition-transform duration-200",
          on
            ? "bg-ar-accent-hot translate-x-[18px] shadow-[0_0_10px_hsl(var(--ar-accent)/0.9)]"
            : "bg-ar-faint translate-x-0",
        )}
      />
    </span>
  );
}

function SignedOut({ onSignIn, showDeletion }: { onSignIn: () => void; showDeletion: boolean }) {
  useEffect(() => {
    if (showDeletion) document.getElementById(DELETE_INFO_ID)?.scrollIntoView();
  }, [showDeletion]);

  const perks = [
    { icon: Footprints, text: "Capture pins and keep them forever" },
    { icon: Zap, text: "Auto-collect drops as you walk past them" },
    { icon: Users, text: "Follow organizations and unlock their follower-only pins" },
    { icon: Wallet, text: "Redeem codes tied to your own wallet" },
  ];

  return (
    <AppShell tabs={false}>
      <div className="absolute left-5 z-20" style={{ top: "calc(var(--ar-top-inset) + 16px)" }}>
        <BackButton />
      </div>
      <div className="ar-scroll relative h-full px-7">
        <div className="ar-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(60%_46%_at_50%_42%,black,transparent)] opacity-45" />
        <div className="pointer-events-none absolute top-[36%] left-1/2 h-[360px] w-[360px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,hsl(var(--ar-accent)/0.2),transparent_64%)] blur-[60px]" />

        <div className="relative flex min-h-full flex-col justify-center py-16">
          {/* Fanned empty cards */}
          <div className="mx-auto mb-7 flex w-fit">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="border-ar-line-bright from-ar-surface-3 to-ar-surface -ml-4 block h-[104px] w-[74px] rounded-[12px] border bg-linear-to-br first:ml-0"
                style={{
                  transform: `rotate(${(i - 1) * 9}deg) translateY(${Math.abs(i - 1) * 5}px)`,
                }}
              />
            ))}
          </div>

          <h1 className="font-hud text-ar-text text-center text-[23px] leading-tight font-bold">
            Start a collection
          </h1>
          <p className="text-ar-dim mx-auto mt-2 max-w-[19rem] text-center text-[13px] leading-relaxed">
            Browse as much as you like. An account is only needed the moment you want to keep
            something.
          </p>

          <ul className="mx-auto mt-6 max-w-[20rem] space-y-2.5">
            {perks.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <span className="border-ar-accent/40 bg-ar-accent/12 text-ar-accent-hot flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] border">
                  <Icon size={13} strokeWidth={2.3} />
                </span>
                <span className="text-ar-dim text-[12.5px] leading-snug">{text}</span>
              </li>
            ))}
          </ul>

          <div className="mt-7 space-y-2">
            <ArButton variant="primary" size="lg" block icon={Wallet} onClick={onSignIn}>
              Connect wallet
            </ArButton>
            <ArLinkButton href="/map" variant="ghost" size="md" block>
              Keep browsing
            </ArLinkButton>
            <button
              onClick={() =>
                document.getElementById(DELETE_INFO_ID)?.scrollIntoView({ behavior: "smooth" })
              }
              className="text-ar-faint hover:text-ar-text block w-full py-1 text-center text-[12px] underline underline-offset-2"
            >
              Delete your {site.name} account
            </button>
          </div>
        </div>

        {/* Public, signed out too: the app stores ask for it. */}
        <div className="relative pb-8">
          <DeleteAccountInfo />
        </div>
      </div>
    </AppShell>
  );
}

/**
 * Which murals the map shows (it used to be a button on the map that cycled through these). A
 * three-way choice, so a small segmented control rather than a switch. Saved on this device.
 */
function MuralLayerSetting() {
  const layer = useMuralLayer((state) => state.layer);
  const setLayer = useMuralLayer((state) => state.setLayer);
  const current = MURAL_OPTIONS.find((option) => option.value === layer) ?? MURAL_OPTIONS[0]!;
  const on = layer !== "off";
  return (
    <div className="flex w-full items-start gap-3 p-3.5">
      <span
        className={cn(
          "mt-[1px] flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border transition-colors",
          on
            ? "border-ar-accent/50 bg-ar-accent/14 text-ar-accent-hot"
            : "border-ar-line text-ar-faint bg-white/[0.04]",
        )}
      >
        <Frame size={15} strokeWidth={2.2} />
      </span>
      <div className="min-w-0 flex-1">
        <span className="font-hud text-ar-text block text-[12.5px] font-bold tracking-[0.1em] uppercase">
          Murals on map
        </span>
        <span className="text-ar-faint mt-1 block text-[11.5px] leading-relaxed">
          {current.body}
        </span>
        <div
          role="radiogroup"
          aria-label="Murals on map"
          className="border-ar-line mt-3 grid grid-cols-3 gap-1 rounded-[12px] border bg-white/[0.04] p-1"
        >
          {MURAL_OPTIONS.map(({ value, label }) => {
            const active = layer === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setLayer(value)}
                className={cn(
                  "font-hud rounded-[9px] py-2 text-[10px] font-bold tracking-[0.08em] uppercase transition-colors",
                  active ? "bg-ar-accent/18 text-ar-accent-hot" : "text-ar-faint",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
