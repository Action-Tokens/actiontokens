"use client";

import {
  ChevronDown,
  ChevronsLeft,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Map as MapIcon,
  Pencil,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import toast from "react-hot-toast";

import { Button } from "@actiontokens/ui/components/button";
import { Sheet, SheetContent, SheetTitle } from "@actiontokens/ui/components/sheet";
import { Skeleton } from "@actiontokens/ui/components/skeleton";
import { cn } from "@actiontokens/ui/lib/cn";
import { LayerBadge } from "@actiontokens/ui/patterns/layer-icon";
import { Segmented } from "@actiontokens/ui/patterns/segmented";

import { api } from "~/trpc/react";

import { setMapMode, useMapMode } from "../map-kit/map-mode";
import { LayerDialog } from "./layer-dialog";
import { REGULAR } from "./layer-view";
import { countLine, designButtonText } from "./layers-panel-text";
import { useArtistLayers, useSelectedLayer, type ArtistLayer } from "./selected-layer";
import { useLayerDesigns } from "./use-layer-designs";

/**
 * The Layers panel on the Pins map: one list of your layers, then Regular pins. Pick a layer to
 * work in (new drops go there); its eye shows or hides it. A layer may have its own map design:
 * turning the layer on loads it (the last designed layer turned on gives the map its look).
 * Regular pins' design is the base look, shown when no designed layer is on.
 */

/* ---------------------------------------------------------------------------------------- */
/* Open / folded, per device                                                                  */

const OPEN_KEY = "action-tokens-org-layers-panel";
const subs = new Set<() => void>();
let openMemory: boolean | null = null;

function readOpen(): boolean {
  if (openMemory !== null) return openMemory;
  try {
    return window.localStorage.getItem(OPEN_KEY) !== "0";
  } catch {
    return true;
  }
}

function setPanelOpen(open: boolean) {
  openMemory = open;
  try {
    window.localStorage.setItem(OPEN_KEY, open ? "1" : "0");
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
  subs.forEach((listener) => listener());
}

function subscribeOpen(listener: () => void) {
  subs.add(listener);
  return () => void subs.delete(listener);
}

const WIDE = "(min-width: 1024px)";
function useWide() {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/**
 * Whether the panel is open. On a phone it opens as a sheet and starts closed (the stored
 * choice is the desktop one).
 */
export function useLayersPanel() {
  const stored = useSyncExternalStore(subscribeOpen, readOpen, () => false);
  const wide = useWide();
  const [phoneOpen, setPhoneOpen] = useState(false);
  return wide
    ? { open: stored, wide, setOpen: setPanelOpen }
    : { open: phoneOpen, wide, setOpen: setPhoneOpen };
}

/* ---------------------------------------------------------------------------------------- */
/* The toolbar button                                                                         */

/** Names the picked layer ("Hospitals +2"), or "Layers" when none is, and opens or folds the panel. */
export function LayersButton({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const selected = useSelectedLayer((state) => state.id);
  const order = useSelectedLayer((state) => state.order);
  const list = useArtistLayers();
  const layer = (list.data ?? []).find((item) => item.id === selected) ?? null;
  const alsoOn = order.filter((key) => key !== (selected ?? REGULAR)).length;
  return (
    <Button
      type="button"
      variant="outline"
      aria-expanded={open}
      aria-label={layer ? `Layers: ${layer.name}` : "Layers"}
      onClick={onToggle}
      className={cn("shadow-sm", className, layer && "border-2")}
      style={layer ? { borderColor: layer.color } : undefined}
    >
      {list.isLoading ? (
        <Loader2 className="animate-spin" />
      ) : layer ? (
        <LayerBadge icon={layer.icon} color={layer.color} size={20} />
      ) : (
        <Layers />
      )}
      <span className="hidden max-w-32 truncate sm:inline">{layer?.name ?? "Layers"}</span>
      {alsoOn > 0 && (
        <span
          className="bg-primary text-primary-foreground rounded-full px-1.5 text-[10px] leading-4 font-semibold"
          aria-label={`and ${alsoOn} more on`}
        >
          +{alsoOn}
        </span>
      )}
      <ChevronDown className={cn("opacity-60 transition-transform", open && "rotate-180")} />
    </Button>
  );
}

/* ---------------------------------------------------------------------------------------- */
/* The panel                                                                                  */

type Count = { pins: number; hotspots: number };

type Props = {
  /** Drops with no layer, once the pins have loaded (the server only counts layers). */
  regular?: Count;
  onClose: () => void;
};

/** Docked on the left of the map on a desktop; a sheet from the bottom on a phone. */
export function LayersPanel({ wide, open, ...props }: Props & { wide: boolean; open: boolean }) {
  if (wide)
    return open ? (
      <aside
        aria-label="Layers"
        className="bg-surface pointer-events-auto flex max-h-full w-80 flex-col overflow-hidden rounded-xl border shadow-lg"
      >
        <PanelBody {...props} />
      </aside>
    ) : null;
  return (
    <Sheet open={open} onOpenChange={(next) => !next && props.onClose()}>
      <SheetContent side="bottom" className="max-h-[80dvh] gap-0 rounded-t-2xl p-0">
        <SheetTitle className="sr-only">Layers</SheetTitle>
        <PanelBody {...props} />
      </SheetContent>
    </Sheet>
  );
}

function PanelBody({ regular, onClose }: Props) {
  const router = useRouter();
  const utils = api.useUtils();
  const list = useArtistLayers();
  const layers = list.data ?? [];
  const base = api.customMap.base.useQuery(undefined, { staleTime: 60_000 });
  const designs = useLayerDesigns();
  const selected = useSelectedLayer((state) => state.id);
  const selectLayer = useSelectedLayer((state) => state.set);
  const shown = useSelectedLayer((state) => state.shown);
  const toggleShown = useSelectedLayer((state) => state.toggleShown);
  // undefined: no dialog; null: New layer; a layer: editing it.
  const [dialog, setDialog] = useState<ArtistLayer | null | undefined>(undefined);
  const mode = useMapMode();
  // The map on screen may be a design that has no 3D view.
  const can3d = designs.look ? designs.look.has3d : true;

  const create = api.customMap.create.useMutation({
    onSuccess: async (map, input) => {
      await utils.layers.list.invalidate();
      await utils.customMap.list.invalidate();
      // A base look is a plain map: it starts as a draft, and goes live once it is published.
      if (!input.layerId)
        toast("Publish it, then choose “Use as base look” on the Maps page.", { duration: 6000 });
      router.push(`/maps/${map.id}`);
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b pr-1.5 pl-3">
        <Layers className="text-fg-muted size-4" />
        <h2 className="ml-1 min-w-0 flex-1 truncate text-sm font-semibold">Layers</h2>
        <Segmented
          label="View"
          value={can3d ? mode : "2d"}
          onChange={setMapMode}
          className="mr-1"
          options={[
            { id: "2d", label: "2D", title: "Flat map" },
            {
              id: "3d",
              label: "3D",
              disabled: !can3d,
              title: can3d ? "Tilt the map and raise buildings" : "This map has no 3D view",
            },
          ]}
        />
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Fold the panel"
          title="Fold"
          onClick={onClose}
        >
          <ChevronsLeft />
        </Button>
      </div>
      <p className="text-fg-muted shrink-0 px-3 pt-2 text-[11px] leading-snug">
        Pick a layer to work in: new drops go there. Turn on{" "}
        <Eye className="inline size-3" aria-hidden /> to see a layer. A layer with a{" "}
        <MapIcon className="inline size-3" aria-hidden /> map design changes how the map looks.
      </p>

      {list.isLoading ? (
        <PanelSkeleton />
      ) : (
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2">
          {layers.map((layer) => (
            <LayerRow
              key={layer.id}
              name={layer.name}
              detail={countLine(layer) || "Empty"}
              badge={<LayerBadge icon={layer.icon} color={layer.color} size={22} />}
              picked={selected === layer.id}
              eye={
                <LayerEye
                  id={layer.id}
                  name={layer.name}
                  selected={selected}
                  shown={shown}
                  toggleShown={toggleShown}
                />
              }
              design={
                <DesignButton
                  design={layer.design}
                  name={layer.name}
                  busy={create.isPending}
                  onCreate={() =>
                    create.mutate({
                      name: `${layer.name} map`.slice(0, 80),
                      owner: "me",
                      layerId: layer.id,
                      template: "standard",
                    })
                  }
                />
              }
              onPick={() => selectLayer(layer.id)}
              onEdit={() => setDialog(layer)}
            />
          ))}
          <LayerRow
            name="Regular pins"
            detail={(regular ? countLine(regular) : "") || "Pins in no layer"}
            badge={
              <span className="bg-surface-2 flex size-[22px] shrink-0 items-center justify-center rounded-full">
                <Layers className="size-3" />
              </span>
            }
            picked={selected === null}
            eye={
              <LayerEye
                id={REGULAR}
                name="your regular pins"
                selected={selected}
                shown={shown}
                toggleShown={toggleShown}
              />
            }
            design={
              base.isLoading ? null : (
                <DesignButton
                  design={base.data ? { id: base.data.id, published: true } : null}
                  name="Regular pins"
                  base
                  busy={create.isPending}
                  onCreate={() =>
                    create.mutate({ name: "Base look", owner: "me", template: "standard" })
                  }
                />
              )
            }
            onPick={() => selectLayer(null)}
          />
          {list.isError && (
            <li className="text-danger px-2 py-1 text-xs">Couldn&apos;t load your layers.</li>
          )}
        </ul>
      )}

      <div className="shrink-0 border-t p-2.5">
        <Button size="sm" className="w-full" onClick={() => setDialog(null)}>
          <Plus /> New layer
        </Button>
      </div>

      {dialog !== undefined && (
        <LayerDialog
          key={dialog?.id ?? "new"}
          // The latest copy, so the dialog follows changes made while it's open (its design
          // added or removed); its fields keep what's being typed.
          layer={dialog ? (layers.find((item) => item.id === dialog.id) ?? dialog) : undefined}
          onClose={() => setDialog(undefined)}
          onSaved={(saved) => {
            setDialog(undefined);
            // A new layer is picked straight away, so what's made next goes in it.
            if (!dialog) selectLayer(saved.id);
          }}
          onDeleted={(id) => {
            setDialog(undefined);
            if (selected === id) selectLayer(null);
            if (shown.includes(id)) toggleShown(id);
          }}
        />
      )}
    </>
  );
}

/** The eye: show this layer's drops too (always on for the one you're in). */
function LayerEye({
  id,
  name,
  selected,
  shown,
  toggleShown,
}: {
  id: string;
  name: string;
  selected: string | null;
  shown: readonly string[];
  toggleShown: (key: string) => void;
}) {
  const inIt = id === (selected ?? REGULAR);
  const on = inIt || shown.includes(id);
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      disabled={inIt}
      aria-pressed={on}
      aria-label={inIt ? `${name}: you're in this layer` : on ? `Hide ${name}` : `Show ${name} too`}
      title={inIt ? "You're in this layer: always shown" : on ? "Hide" : "Show on the map too"}
      className={cn("shrink-0", on ? "text-primary-text" : "text-fg-muted", inIt && "opacity-100")}
      onClick={() => toggleShown(id)}
    >
      {on ? <Eye /> : <EyeOff />}
    </Button>
  );
}

/** A layer's map design: add one, or open it (published, or still a draft). */
function DesignButton({
  design,
  name,
  base = false,
  busy,
  onCreate,
}: {
  design: { id: string; published: boolean } | null;
  name: string;
  base?: boolean;
  busy: boolean;
  onCreate: () => void;
}) {
  const text = designButtonText({ name, design, base });
  if (!design)
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        className="text-fg-muted h-7 shrink-0 px-2 text-[11px]"
        title={text.ariaLabel}
        aria-label={text.ariaLabel}
        onClick={onCreate}
      >
        <Plus className="size-3" /> {text.label}
      </Button>
    );
  return (
    <Button
      asChild
      size="sm"
      variant="ghost"
      className={cn(
        "h-7 shrink-0 px-2 text-[11px]",
        design.published ? "text-primary-text" : "text-warning",
      )}
    >
      <Link href={`/maps/${design.id}`} title={text.ariaLabel} aria-label={text.ariaLabel}>
        <MapIcon className="size-3" /> {text.label}
      </Link>
    </Button>
  );
}

/** One layer: its eye, pick it, its design, and Edit. */
function LayerRow({
  name,
  detail,
  badge,
  picked,
  eye,
  design,
  onPick,
  onEdit,
}: {
  name: string;
  detail: string;
  badge: React.ReactNode;
  picked: boolean;
  eye: React.ReactNode;
  design: React.ReactNode;
  onPick: () => void;
  onEdit?: () => void;
}) {
  return (
    <li className="flex items-center gap-0.5">
      {eye}
      <button
        type="button"
        role="radio"
        aria-checked={picked}
        onClick={onPick}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left",
          picked ? "bg-primary/15" : "hover:bg-surface-2",
        )}
      >
        {badge}
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-[13px]", picked && "font-semibold")}>
            {name}
          </span>
          <span className="text-fg-muted block truncate text-[11px]">{detail}</span>
        </span>
      </button>
      {design}
      {onEdit ? (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={`Edit ${name}`}
          className="shrink-0"
          onClick={onEdit}
        >
          <Pencil />
        </Button>
      ) : (
        <span className="w-8 shrink-0" />
      )}
    </li>
  );
}

/** While the layers load: a few rows. */
function PanelSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading layers"
      className="min-h-0 flex-1 space-y-1.5 overflow-hidden p-3"
    >
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="flex items-center gap-2">
          <Skeleton className="size-6 shrink-0 rounded-full" />
          <Skeleton className="size-[22px] shrink-0 rounded-full" />
          <div className="flex-1 space-y-1">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-2.5 w-14" />
          </div>
        </div>
      ))}
    </div>
  );
}
