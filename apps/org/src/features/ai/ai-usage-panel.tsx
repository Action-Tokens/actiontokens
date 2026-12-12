"use client";

import { format } from "date-fns";
import { Download, Loader2 } from "lucide-react";
import toast from "react-hot-toast";

import {
  operationLabel,
  PROVIDER_INFO,
  QUOTA_KINDS,
  QUOTA_LABEL,
  type Provider,
} from "@actiontokens/ai/catalog";
import { Button } from "@actiontokens/ui/components/button";
import { cn } from "@actiontokens/ui/lib/cn";

import { api, type RouterOutputs } from "~/trpc/react";

type Overview = RouterOutputs["aiSettings"]["overview"];

const credits = (n: number) => (n >= 100 ? Math.round(n) : Number(n.toFixed(2))).toLocaleString();

/** What is left of today's free allowance, per kind. */
export function AllowanceCard({ status }: { status: Overview["status"] }) {
  if (status.unlimited)
    return (
      <p className="bg-muted/50 rounded-xl p-3 text-sm">
        Admin: your AI runs on the platform&apos;s keys with no daily limit.
      </p>
    );
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Free today</h3>
      <p className="text-muted-foreground text-sm">
        Used when you have no working key of your own. Resets at midnight UTC.
      </p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-2">
        {QUOTA_KINDS.filter((k) => k === "text" || k === "image").map((kind) => {
          const left = status.left?.[kind] ?? 0;
          return (
            <li key={kind} className="border-foreground/10 rounded-xl border-2 p-3">
              <p className={cn("num text-xl font-semibold", left === 0 && "text-danger")}>
                {left}
                <span className="text-muted-foreground text-sm font-normal">
                  {" "}
                  / {status.limit[kind]}
                </span>
              </p>
              <p className="text-muted-foreground text-xs">{QUOTA_LABEL[kind]} left</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Totals and the calls themselves, for the person (or, for admins, anyone: `userId`). */
export function UsagePanel({ userId }: { userId?: string }) {
  const usage = api.aiSettings.usage.useQuery({ userId, days: 30 });
  const history = api.aiSettings.history.useInfiniteQuery(
    { userId, limit: 25 },
    { getNextPageParam: (page) => page.nextCursor ?? undefined },
  );
  const exportCsv = api.aiSettings.exportHistory.useMutation({
    onSuccess: (rows) => {
      if (rows.length === 0) return toast("Nothing to export yet");
      const head = Object.keys(rows[0]!);
      const cell = (v: unknown) =>
        `"${String(v instanceof Date ? v.toISOString() : v).replace(/"/g, '""')}"`;
      const csv = [
        head.join(","),
        ...rows.map((r) => head.map((h) => cell(r[h as keyof typeof r])).join(",")),
      ].join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = "ai-usage.csv";
      a.click();
      URL.revokeObjectURL(a.href);
    },
    onError: (e) => toast.error(e.message),
  });

  const items = history.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="font-semibold">Usage</h3>
        {usage.data ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Calls today" value={usage.data.today.calls} />
              <Stat label="Credits today" value={credits(usage.data.today.credits)} />
              <Stat label="Calls, 30 days" value={usage.data.range.calls} />
              <Stat label="Credits, 30 days" value={credits(usage.data.range.credits)} />
            </div>
            <p className="text-muted-foreground text-xs">
              1 credit = $0.001 of provider cost. Calls on your own key are billed by the provider,
              not by us.
            </p>
            {usage.data.byOperation.length > 0 && (
              <div className="border-foreground/10 divide-foreground/10 divide-y rounded-xl border-2 text-sm">
                {usage.data.byOperation.map((row) => (
                  <div
                    key={`${row.operation}-${row.keySource}`}
                    className="flex items-center gap-3 p-2.5"
                  >
                    <span className="flex-1">{operationLabel(row.operation)}</span>
                    <span className="text-muted-foreground text-xs">
                      {row.keySource === "user" ? "own key" : "platform"}
                    </span>
                    <span className="num w-16 text-right">{row.calls}</span>
                    <span className="num w-20 text-right">{credits(row.credits)} cr</span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <Loader2 className="text-muted-foreground size-4 animate-spin" />
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">History</h3>
          <Button
            size="sm"
            variant="outline"
            disabled={exportCsv.isPending}
            onClick={() => exportCsv.mutate({ userId })}
          >
            <Download className="size-4" /> CSV
          </Button>
        </div>
        {history.isPending ? (
          <Loader2 className="text-muted-foreground size-4 animate-spin" />
        ) : items.length === 0 ? (
          <p className="text-muted-foreground text-sm">No AI calls yet.</p>
        ) : (
          <div className="border-foreground/10 divide-foreground/10 divide-y rounded-xl border-2 text-sm">
            {items.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-2.5">
                <span className="text-muted-foreground num w-32 text-xs">
                  {format(new Date(item.at), "MMM d, HH:mm")}
                </span>
                <span className="min-w-0 flex-1">
                  {operationLabel(item.operation)}
                  {userId === "all" && <span className="text-muted-foreground"> · {item.by}</span>}
                </span>
                <span className="text-muted-foreground text-xs">
                  {PROVIDER_INFO[item.provider as Provider]?.label ?? item.provider} · {item.model}
                </span>
                <span className="text-muted-foreground text-xs">
                  {item.isFree ? "free" : item.keySource === "user" ? "own key" : "platform"}
                </span>
                <span className="num w-20 text-right">{credits(item.credits)} cr</span>
                {item.status !== "ok" && (
                  <span className="text-danger w-full text-xs">{item.error ?? "Failed"}</span>
                )}
              </div>
            ))}
          </div>
        )}
        {history.hasNextPage && (
          <Button
            size="sm"
            variant="outline"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            {history.isFetchingNextPage ? <Loader2 className="size-4 animate-spin" /> : "Load more"}
          </Button>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="border-foreground/10 rounded-xl border-2 p-3">
      <p className="num text-xl font-semibold">{value}</p>
      <p className="text-muted-foreground text-xs">{label}</p>
    </div>
  );
}
