"use client";

import { Coins } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";

import { cn } from "@actiontokens/ui/lib/cn";
import { AiCostChip, costSummary } from "@actiontokens/ui/patterns/ai-cost-chip";

import { api } from "~/trpc/react";

/** The artist's local wall-clock time and zone, so the AI picks sensible dates. */
export function localNow() {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return {
    now: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

/** "12 AI uses left today", with a way to add a key; hidden for admins (unlimited). */
export function AiQuota({ kind, className }: { kind: "text" | "image"; className?: string }) {
  const usage = api.ai.usage.useQuery(undefined, { staleTime: 30_000 });
  if (!usage.data || usage.data.unlimited) return null;
  const left = usage.data[kind] ?? 0;
  return (
    <span className={cn("num text-xs", left === 0 ? "text-danger" : "text-fg-muted", className)}>
      {left} {kind === "image" ? "image" : "AI"} {left === 1 ? "use" : "uses"} left today
      {left <= 3 && (
        <>
          {" · "}
          <Link href="/ai" className="underline">
            Add your own API key
          </Link>
        </>
      )}
    </span>
  );
}

/**
 * An AI error as a toast; when the free uses are gone it carries a button to add a key.
 * Use as `onError: aiErrorToast`.
 */
export function aiErrorToast(error: {
  message: string;
  data?: { appCode?: string | null } | null;
}) {
  if (error.data?.appCode === "AI_LIMIT_REACHED")
    return toast.error(
      (t) => (
        <span className="text-sm">
          {error.message}{" "}
          <Link href="/ai" className="font-semibold underline" onClick={() => toast.dismiss(t.id)}>
            Add API key
          </Link>
        </span>
      ),
      { duration: 9000 },
    );
  return toast.error(error.message);
}

/* ── What an AI answer cost ───────────────────────────────────────────────── */

/** Where an answer's cost is looked up: calls since a moment (by operation), or one job / run. */
export type AiCostTarget = {
  since: Date;
  operations?: string[];
  jobId?: string;
  /** Several jobs that together made one answer. */
  jobIds?: string[];
  generationId?: string;
};

/**
 * Remembers when an AI request was sent, so its cost can be shown once the answer is back.
 * Call `start()` when sending (onMutate) and `done()` when the answer arrives (onSuccess);
 * render `<AiCostNote target={cost.target} />` under the answer.
 */
export function useAiCost(operations?: string[]) {
  const [state, setState] = useState<{ since: Date; ready: boolean } | null>(null);
  const key = operations?.join(",");
  return useMemo(
    () => ({
      start: () => setState({ since: new Date(), ready: false }),
      done: () =>
        setState((s) => (s ? { ...s, ready: true } : { since: new Date(0), ready: true })),
      reset: () => setState(null),
      target:
        state?.ready === true
          ? { since: state.since, operations: key ? key.split(",") : undefined }
          : null,
    }),
    [state, key],
  );
}

/** The cost chip under an AI answer (see `AiCostChip`); hidden until the answer is back. */
export function AiCostNote({
  target,
  className,
  done,
}: {
  target: AiCostTarget | null | undefined;
  className?: string;
  /** Also show a success toast with this title and the cost, once, when the cost arrives. */
  done?: string;
}) {
  const q = api.aiSettings.callCost.useQuery(
    target
      ? {
          since: target.since,
          operations: target.operations,
          jobId: target.jobId,
          jobIds: target.jobIds,
          generationId: target.generationId,
        }
      : { since: new Date(0) },
    { enabled: !!target, staleTime: Infinity, refetchOnWindowFocus: false },
  );
  const key = target ? targetKey(target) : null;
  const data = q.data;
  useEffect(() => {
    if (!done || !key || !data || data.calls === 0 || announced.has(key)) return;
    announced.add(key);
    toast.success(
      <span className="grid gap-0.5">
        <span className="font-semibold">{done}</span>
        <span className="num text-fg-muted inline-flex items-center gap-1 text-xs whitespace-nowrap">
          <Coins className="text-primary-text size-3" /> {costSummary(data)}
        </span>
      </span>,
      { id: `ai-cost:${key}`, duration: 5000 },
    );
  }, [done, key, data]);
  if (!target) return null;
  return <AiCostChip cost={q.data} loading={q.isLoading} className={className} />;
}

/** Answers whose cost toast was shown, so remounting doesn't show it again. */
const announced = new Set<string>();
const targetKey = (t: AiCostTarget) =>
  t.jobIds?.join(",") ??
  t.jobId ??
  t.generationId ??
  `${t.since.getTime()}:${t.operations?.join(",") ?? ""}`;
