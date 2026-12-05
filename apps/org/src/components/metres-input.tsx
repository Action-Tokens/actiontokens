"use client";

import { useState, type ComponentProps } from "react";

import { metresToShort, shortToMetres, shortUnit } from "@actiontokens/utils/units";
import { Input } from "@actiontokens/ui/components/input";

import { useDistanceUnits } from "~/lib/use-distance-units";

/** "m" or "ft": the unit a short distance is typed in, for labels and hints. */
export function useShortUnit() {
  return shortUnit({ units: useDistanceUnits() });
}

/**
 * A short distance (a pin's spread, an unlock radius) typed in the person's units, feet or
 * metres. The form keeps metres: `value` and `onChange` are whole metres as text, so the form's
 * state, drafts and checks don't change. The field keeps what was typed until the form's value
 * moves on its own (a draft loaded, an AI fill).
 */
export function MetresInput({
  value,
  onChange,
  ...props
}: Omit<ComponentProps<"input">, "value" | "onChange"> & {
  value: string;
  onChange: (metres: string) => void;
}) {
  const units = useDistanceUnits();
  const toText = (metres: string) =>
    metres === "" ? "" : String(Math.round(metresToShort(Number(metres), { units })));
  const toMetres = (text: string) =>
    text === "" ? "" : String(Math.round(shortToMetres(Number(text), { units })));

  const [text, setText] = useState(() => toText(value));
  const [seen, setSeen] = useState({ value, units });
  if (seen.value !== value || seen.units !== units) {
    setSeen({ value, units });
    // Only replace the typing when the form's metres no longer match it.
    if (toMetres(text) !== value || seen.units !== units) setText(toText(value));
  }

  return (
    <Input
      inputMode="numeric"
      {...props}
      value={text}
      onChange={(event) => {
        const next = event.target.value.replace(/\D/g, "").slice(0, units === "imperial" ? 5 : 4);
        setText(next);
        onChange(toMetres(next));
      }}
    />
  );
}
