"use client";

import { Check } from "lucide-react";

import { saveUnitsChoice, type DistanceUnits } from "@actiontokens/utils/units";
import { cn } from "@actiontokens/ui/lib/cn";

import { useDistanceUnits } from "~/lib/use-distance-units";

const OPTIONS: { id: DistanceUnits; label: string; sample: string }[] = [
  { id: "imperial", label: "Feet & miles", sample: "250 ft · 1.2 mi" },
  { id: "metric", label: "Meters & km", sample: "75 m · 1.9 km" },
];

/**
 * Settings → Preferences: distance units, shared with the AR app and the fan app (a cookie, see
 * `@actiontokens/utils/units`). Saving reloads so every distance in the portal switches.
 */
export function UnitsPreference() {
  const units = useDistanceUnits();
  const choose = (id: DistanceUnits) => {
    if (id === units) return;
    saveUnitsChoice(id);
    window.location.reload();
  };

  return (
    <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Distance units">
      {OPTIONS.map((o) => {
        const on = units === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => choose(o.id)}
            className={cn(
              "flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors",
              on ? "border-primary bg-primary/10" : "hover:bg-surface-2",
            )}
          >
            <span>
              <span className="block font-semibold">{o.label}</span>
              <span className="text-fg-muted block text-sm">{o.sample}</span>
            </span>
            {on && <Check className="text-primary size-5 shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}
