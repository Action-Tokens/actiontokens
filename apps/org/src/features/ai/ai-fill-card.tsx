"use client";

import { Loader2, Sparkles, Undo2, Wand2 } from "lucide-react";
import { useState } from "react";

import type { FillForm, FillResult } from "@actiontokens/api";
import { Button } from "@actiontokens/ui/components/button";
import { Textarea } from "@actiontokens/ui/components/textarea";
import { cn } from "@actiontokens/ui/lib/cn";
import { useFormCard } from "@actiontokens/ui/patterns/form-card";

import { api } from "~/trpc/react";

import { AiCostNote, aiErrorToast, AiQuota, localNow, useAiCost } from "./shared";

/**
 * "Fill with AI" at the top of a create form: describe it in a sentence and
 * every field is filled in for review. `apply` writes the result into the form
 * and returns an undo function, so the artist can take it all back.
 */
export function AiFillCard<F extends FillForm>({
  form,
  context,
  apply,
  examples,
}: {
  form: F;
  /** Current form values, so the AI can build on what's there. */
  context?: Record<string, string>;
  apply: (result: FillResult<F>) => (() => void) | void;
  examples?: string[];
}) {
  // In a map card it is tighter, so the form fields show on the first screen (as Wadzzo's).
  const inCard = Boolean(useFormCard());
  const [prompt, setPrompt] = useState("");
  const [undo, setUndo] = useState<(() => void) | null>(null);
  const cost = useAiCost(["ai.fill"]);
  const fill = api.ai.fillForm.useMutation({
    onMutate: cost.start,
    onSuccess: (result) => {
      cost.done();
      // Apply first: inside the updater it would set the form's state while React renders.
      const restore = apply(result as FillResult<F>) ?? null;
      setUndo(() => restore);
    },
    onError: aiErrorToast,
  });

  const ready = prompt.trim().length >= 3;
  const run = () => fill.mutate({ form, prompt, ...localNow(), context: context ?? {} });

  return (
    <section
      className={cn(
        "border-primary/30 from-primary/10 via-surface to-surface relative overflow-hidden border-2 bg-linear-to-br",
        inCard ? "rounded-xl p-3" : "rounded-[1.4rem] p-5",
      )}
    >
      <div className="mb-3 flex items-center gap-2">
        <span className="bg-primary text-primary-foreground flex size-7 -rotate-6 items-center justify-center rounded-lg">
          <Sparkles className="size-4" />
        </span>
        <h2 className={cn("display", inCard ? "text-lg" : "text-2xl")}>Fill with AI</h2>
        <AiQuota kind="text" className="ml-auto" />
      </div>
      <Textarea
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && ready) {
            event.preventDefault();
            run();
          }
        }}
        rows={inCard ? 1 : 2}
        maxLength={2000}
        placeholder="Describe what you want in a sentence or two…"
        className={cn("bg-surface resize-none", inCard && "min-h-10 py-2")}
        aria-label="Describe what you want the AI to fill in"
      />
      {examples && !prompt && (inCard ? examples.slice(0, 1) : examples).length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(inCard ? examples.slice(0, 1) : examples).map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setPrompt(example)}
              className={cn(
                "bg-surface text-fg-muted hover:border-primary/40 hover:text-fg rounded-full border px-2.5 py-1 text-xs transition-colors",
                inCard && "max-w-full truncate",
              )}
            >
              {example}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center gap-2">
        <p className={cn("text-fg-muted hidden text-xs", !inCard && "sm:block")}>
          Nothing is saved. You review every field first.
        </p>
        <div className="ml-auto flex items-center gap-2">
          {!fill.isPending && (
            <AiCostNote target={cost.target} done="Filled in. Review everything before you save." />
          )}
          {undo && !fill.isPending && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                undo();
                setUndo(null);
              }}
            >
              <Undo2 /> Undo
            </Button>
          )}
          <Button type="button" size="sm" onClick={run} disabled={fill.isPending || !ready}>
            {fill.isPending ? <Loader2 className="animate-spin" /> : <Wand2 />}
            {fill.isPending ? "Filling…" : "Fill form"}
          </Button>
        </div>
      </div>
    </section>
  );
}
