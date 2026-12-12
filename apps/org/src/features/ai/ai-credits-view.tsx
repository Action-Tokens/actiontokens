"use client";

import { Loader2 } from "lucide-react";

import { ErrorState } from "@actiontokens/ui/patterns/error-state";

import { api } from "~/trpc/react";

import { AiProvidersSection } from "./ai-providers-section";
import { AllowanceCard, UsagePanel } from "./ai-usage-panel";

/** AI & credits: free allowance left, your own keys and models, and what you've used. */
export function AiCreditsView() {
  const overview = api.aiSettings.overview.useQuery();
  if (overview.isPending)
    return (
      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </div>
    );
  if (overview.isError)
    return (
      <ErrorState
        message="Couldn't load your AI settings."
        onRetry={() => void overview.refetch()}
      />
    );
  return (
    <div className="space-y-8">
      <AllowanceCard status={overview.data.status} />
      <AiProvidersSection data={overview.data} />
      <UsagePanel />
    </div>
  );
}
