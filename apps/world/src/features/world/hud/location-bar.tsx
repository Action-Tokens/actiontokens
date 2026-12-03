"use client";

import { ChevronRight, MapPin } from "lucide-react";

import { type Plot } from "../layout";
import { COUNTY, placesOf } from "../regions";
import { Panel } from "./panel";

/** Top centre: where the player is, from the county down to the plot and subplot. */
export function LocationBar({
  plot,
  inside,
  subplot,
}: {
  plot: Plot | null;
  inside: boolean;
  subplot: number | null;
}) {
  const places = plot ? placesOf(plot.gridX, plot.gridY) : null;
  const parts = [
    COUNTY,
    places?.district.name,
    places?.city.name,
    places?.local.name,
    plot && (inside || subplot !== null) ? `Map ${plot.ref} · ${plot.code}` : null,
    plot && inside && subplot !== null ? `Subplot ${subplot + 1}` : null,
  ].filter(Boolean) as string[];
  return (
    <Panel className="hidden items-center gap-1 px-3 py-2 text-xs lg:flex">
      <MapPin className="size-3.5 text-[#4dff2a]" />
      {parts.map((part, i) => (
        <span key={part} className="flex items-center gap-1">
          {i > 0 && <ChevronRight className="size-3 text-white/35" />}
          <span className={i === parts.length - 1 ? "font-semibold text-white" : "text-white/60"}>
            {part}
          </span>
        </span>
      ))}
    </Panel>
  );
}
