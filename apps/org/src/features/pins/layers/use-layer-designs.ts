import { useMemo } from "react";

import { pickLayerDesigns, type DesignRef } from "@actiontokens/map-style";

import { api } from "~/trpc/react";

import { useArtistLayers, useSelectedLayer } from "./selected-layer";

/**
 * The pin map's look (layer designs): the design of the last layer turned on that has a
 * published one, else the organization's base look (else the site's); and the drawings of the other
 * designed layers that are on.
 */
export function useLayerDesigns(): {
  look: (DesignRef & { name: string }) | null;
  overlays: DesignRef[];
  /** Still finding out which designs exist (draw nothing yet, so the style isn't swapped). */
  loading: boolean;
} {
  const layers = useArtistLayers();
  const base = api.customMap.base.useQuery(undefined, { staleTime: 60_000 });
  const order = useSelectedLayer((s) => s.order);
  return useMemo(() => {
    const list = layers.data ?? [];
    const designs = new Map(list.flatMap((l) => (l.design ? [[l.id, l.design] as const] : [])));
    const { look, overlays } = pickLayerDesigns({
      order,
      designs,
      base: base.data ? { ...base.data, published: true } : null,
    });
    const owner = look && list.find((l) => l.design?.id === look.id);
    return {
      look: look ? { ...look, name: owner ? owner.name : "Base look" } : null,
      overlays,
      loading: layers.isLoading || base.isLoading,
    };
  }, [layers.data, layers.isLoading, base.data, base.isLoading, order]);
}
