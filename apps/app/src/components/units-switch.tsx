"use client";

import { useSyncExternalStore } from "react";

import {
  defaultUnits,
  saveUnitsChoice,
  units,
  type DistanceUnits,
} from "@actiontokens/utils/units";
import { cn } from "@actiontokens/ui/lib/cn";

const OPTIONS: { id: DistanceUnits; label: string }[] = [
  { id: "imperial", label: "Feet & miles" },
  { id: "metric", label: "Meters & km" },
];

/** The choice only changes on this page through a reload, so there is nothing to listen to. */
const noop = () => () => undefined;

/** The person's distance units, safe to render (the server shows feet & miles until the browser reads the choice). */
export const useDistanceUnits = (): DistanceUnits =>
  useSyncExternalStore(noop, units, defaultUnits);

/**
 * Feet & miles / Meters & km segmented switch, like the theme switch. Shared with the AR app and
 * the portal (a cookie, see `@actiontokens/utils/units`); saving reloads so every distance switches.
 */
export function UnitsSwitch() {
  const current = useDistanceUnits();
  return (
    <div
      role="radiogroup"
      aria-label="Distance units"
      className="bg-surface inline-flex gap-0.5 rounded-full border p-[3px]"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={current === option.id}
          onClick={() => {
            if (option.id === current) return;
            saveUnitsChoice(option.id);
            window.location.reload();
          }}
          className={cn(
            "text-fg-muted rounded-full px-3 py-1.5 text-[13px] font-semibold",
            current === option.id && "bg-surface-3 text-fg",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
