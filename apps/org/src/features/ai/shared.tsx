"use client";

import Link from "next/link";
import toast from "react-hot-toast";

import { cn } from "@actiontokens/ui/lib/cn";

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
