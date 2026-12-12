import { pickLayerDesigns, type DesignRef } from "@actiontokens/map-style";
import type { MapLayerChip } from "@actiontokens/ar-core/layers";

import { api } from "~/trpc/react";

import { useMapLayer, type LayerView } from "./layers";
import { useMapLayers } from "./useMapLayers";

/**
 * Which map designs the fan map loads (layer designs): the look of the last designed layer turned
 * on (`view.layers` is in the order they were turned on), else the base look (the organization's, with
 * `organizationId`, else the site's), else none (the app's own map types). The other designed layers on
 * add their drawings. Only listed layers count: one whose chip has gone gives nothing.
 */
export function fanLayerDesigns(
  view: LayerView,
  layers: readonly Pick<MapLayerChip, "id" | "design">[],
  base: DesignRef | null | undefined,
): { look: DesignRef | null; overlays: DesignRef[] } {
  const designs = new Map(
    layers.flatMap((l) => (l.design ? [[l.id, { ...l.design, published: true }] as const] : [])),
  );
  return pickLayerDesigns({
    order: view.layers,
    designs,
    base: base ? { ...base, published: true } : null,
  });
}

/** The fan map's designs; `loading` until the base look is known. */
export function useFanLayerDesigns(organizationId?: string) {
  const view = useMapLayer((s) => s.view);
  const { layers } = useMapLayers();
  const base = api.maps.base.useQuery(organizationId ? { organizationId } : undefined, {
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
  });
  return { ...fanLayerDesigns(view, layers, base.data), loading: base.isPending };
}
