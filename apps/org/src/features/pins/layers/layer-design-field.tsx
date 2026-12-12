"use client";

import { Loader2, Paintbrush } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";

import { Button, buttonVariants } from "@actiontokens/ui/components/button";

import { api } from "~/trpc/react";

import type { ArtistLayer } from "./selected-layer";

/**
 * A layer's own map design: turning the layer on changes how the map looks, turning it off
 * changes it back. Add one (opens the map editor), edit it, or remove it. Only for a saved layer.
 */
export function LayerDesignField({ layer, disabled }: { layer: ArtistLayer; disabled?: boolean }) {
  const router = useRouter();
  const utils = api.useUtils();
  const add = api.customMap.create.useMutation({
    onSuccess: async (map) => {
      await utils.layers.list.invalidate();
      router.push(`/maps/${map.id}`);
    },
    onError: (e) => toast.error(e.message),
  });
  const remove = api.customMap.delete.useMutation({
    onSuccess: async () => {
      await utils.layers.list.invalidate();
      await utils.customMap.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const design = layer.design;

  return (
    <div className="grid gap-1.5">
      <p className="text-sm font-medium">Map design</p>
      <p className="text-fg-muted text-xs">
        {design
          ? design.published
            ? `Anyone who turns on ${layer.name} sees this look.`
            : "Draft: it changes nothing until you publish it."
          : `Give ${layer.name} its own look: colours, labels, 3D, drawings.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {design ? (
          <>
            <Link
              href={`/maps/${design.id}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Paintbrush /> Edit design
            </Link>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-danger"
              disabled={disabled || remove.isPending}
              onClick={() => remove.mutate({ id: design.id })}
            >
              Remove design
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled || add.isPending}
            onClick={() =>
              add.mutate({
                name: `${layer.name} map`.slice(0, 80),
                owner: "me",
                layerId: layer.id,
                template: "standard",
              })
            }
          >
            {add.isPending ? <Loader2 className="animate-spin" /> : <Paintbrush />} Add a design
          </Button>
        )}
      </div>
    </div>
  );
}
