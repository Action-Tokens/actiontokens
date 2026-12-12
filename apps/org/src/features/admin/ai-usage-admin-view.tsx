"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@actiontokens/ui/components/button";
import { PageBody, PageHeader } from "@actiontokens/ui/patterns/page-header";

import { api } from "~/trpc/react";

import { UsagePanel } from "../ai/ai-usage-panel";

/** Admin › AI usage: everyone's AI calls, or one person's. */
export function AiUsageAdminView() {
  const [who, setWho] = useState<string>("all");
  const people = api.aiSettings.people.useQuery({});
  const report = api.aiSettings.report.useQuery({
    userId: who,
    from: new Date(Date.now() - 30 * 86_400_000),
  });
  return (
    <PageBody>
      <PageHeader
        title="AI usage"
        description="Every AI call, who made it, which key paid and what it cost. Last 30 days."
      />
      {report.data && (
        <div className="mb-6 grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          <Total label="Calls" value={report.data.totals.calls} />
          <Total label="Credits" value={Math.round(report.data.totals.credits)} />
          <Total label="On free uses" value={report.data.totals.freeCalls} />
          <Total label="On own keys" value={report.data.totals.ownKeyCalls} />
          <Total label="Failed" value={report.data.totals.failed} />
        </div>
      )}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={who === "all" ? "default" : "outline"}
          onClick={() => setWho("all")}
        >
          Everyone
        </Button>
        {people.isPending && <Loader2 className="size-4 animate-spin" />}
        {people.data?.slice(0, 12).map((p) => (
          <Button
            key={p.id}
            size="sm"
            variant={who === p.id ? "default" : "outline"}
            onClick={() => setWho(p.id)}
          >
            {p.name} · {p.calls30d}
          </Button>
        ))}
      </div>
      <UsagePanel key={who} userId={who} />
    </PageBody>
  );
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="border-foreground/10 rounded-xl border-2 p-3">
      <p className="num text-xl font-semibold">{value.toLocaleString()}</p>
      <p className="text-muted-foreground text-xs">{label}</p>
    </div>
  );
}
