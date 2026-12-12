"use client";

import { Copy, Map as MapIcon, Pencil, Plus, Radio, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import toast from "react-hot-toast";

import { Button, buttonVariants } from "@actiontokens/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@actiontokens/ui/components/dialog";
import { Input } from "@actiontokens/ui/components/input";
import { Label } from "@actiontokens/ui/components/label";
import { ConfirmDialog } from "@actiontokens/ui/patterns/confirm-dialog";
import { EmptyState } from "@actiontokens/ui/patterns/empty-state";
import { PageBody, PageHeader } from "@actiontokens/ui/patterns/page-header";
import { cn } from "@actiontokens/ui/lib/cn";

import { api, type RouterOutputs } from "~/trpc/react";

type Owner = "me" | "site";
type Row = RouterOutputs["customMap"]["list"][number];

/** The organization's custom maps (and, for admins, the site's): make one, open it in the editor. */
export function MapsList() {
  const status = api.portal.status.useQuery();
  const isAdmin = Boolean(status.data?.isAdmin);
  const hasPage = status.data?.signedIn === true && status.data.artist?.step === "READY";
  const [owner, setOwner] = useState<Owner>("me");
  const active: Owner = owner === "site" && isAdmin ? "site" : hasPage ? "me" : "site";
  const [creating, setCreating] = useState(false);

  return (
    <PageBody>
      <PageHeader
        title="Map designs"
        description="Design how your map looks, with or without AI, then publish it to your pin map."
        actions={
          <Button onClick={() => setCreating(true)} disabled={!hasPage && !isAdmin}>
            <Plus className="size-4" /> New map
          </Button>
        }
      />
      {isAdmin && hasPage && (
        <div className="mb-4 flex gap-2 text-sm">
          {(["me", "site"] as const).map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => setOwner(o)}
              className={cn(
                "rounded-full border px-3 py-1",
                active === o ? "bg-foreground text-background" : "text-fg-muted",
              )}
            >
              {o === "me" ? "My maps" : "Site maps"}
            </button>
          ))}
        </div>
      )}
      <MapGrid owner={active} />
      <NewMapDialog open={creating} onOpenChange={setCreating} owner={active} />
    </PageBody>
  );
}

function MapGrid({ owner }: { owner: Owner }) {
  const utils = api.useUtils();
  const maps = api.customMap.list.useQuery({ owner });
  const [deleting, setDeleting] = useState<Row | null>(null);
  const router = useRouter();
  const refresh = async () => {
    await Promise.all([utils.customMap.list.invalidate(), utils.customMap.base.invalidate()]);
  };
  const remove = api.customMap.delete.useMutation({
    onSuccess: async () => {
      setDeleting(null);
      await refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const setLive = api.customMap.setLive.useMutation({
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const copy = api.customMap.create.useMutation({
    onSuccess: (m) => router.push(`/maps/${m.id}`),
    onError: (e) => toast.error(e.message),
  });

  if (maps.isLoading) return <p className="text-fg-muted text-sm">Loading…</p>;
  if (maps.error) return <p className="text-danger text-sm">{maps.error.message}</p>;
  if (!maps.data?.length)
    return (
      <EmptyState
        icon={MapIcon}
        title="No maps yet"
        description="Start from a template, then change colours, labels and 3D, or ask the AI for a look."
      />
    );
  return (
    <>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {maps.data.map((m) => (
          <li key={m.id} className="bg-surface flex flex-col gap-3 rounded-xl border p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold">{m.name}</p>
                <p className="text-fg-muted text-xs">
                  {m.published ? `Published v${m.publishedVersion}` : "Draft"} ·{" "}
                  {m.layer ? `Layer ${m.layer.name}` : m.template}
                </p>
              </div>
              {m.isLive && (
                <span className="bg-success/15 text-success inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
                  <Radio className="size-3" /> Base look
                </span>
              )}
            </div>
            {m.description && <p className="text-fg-muted line-clamp-2 text-sm">{m.description}</p>}
            <div className="mt-auto flex flex-wrap gap-2">
              <Link href={`/maps/${m.id}`} className={buttonVariants({ size: "sm" })}>
                <Pencil className="size-3.5" /> Edit
              </Link>
              {!m.layerId && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={setLive.isPending || (!m.published && !m.isLive)}
                  onClick={() => setLive.mutate({ id: m.id, live: !m.isLive })}
                >
                  {m.isLive ? "Stop using as base look" : "Use as base look"}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Duplicate ${m.name}`}
                disabled={copy.isPending}
                onClick={() =>
                  copy.mutate({ name: `${m.name} copy`.slice(0, 80), owner, fromMapId: m.id })
                }
              >
                <Copy className="size-3.5" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete ${m.name}`}
                onClick={() => setDeleting(m)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "this map"}?`}
        description="The map and its published versions are removed. This can't be undone."
        confirmLabel="Delete map"
        destructive
        busy={remove.isPending}
        onConfirm={() => deleting && remove.mutate({ id: deleting.id })}
      />
    </>
  );
}

function NewMapDialog({
  open,
  onOpenChange,
  owner,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  owner: Owner;
}) {
  const router = useRouter();
  const templates = api.customMap.templates.useQuery(undefined, { enabled: open });
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("standard");
  const create = api.customMap.create.useMutation({
    onSuccess: (m) => router.push(`/maps/${m.id}`),
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New map</DialogTitle>
          <DialogDescription>
            Pick a starting point. You can change everything later.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="map-name">Name</Label>
            <Input
              id="map-name"
              value={name}
              maxLength={80}
              placeholder="Night city"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium">Template</legend>
            <div className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
              {(templates.data ?? []).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplate(t.id)}
                  aria-pressed={template === t.id}
                  className={cn(
                    "rounded-lg border p-3 text-left text-sm",
                    template === t.id ? "border-foreground ring-foreground ring-1" : "",
                  )}
                >
                  <span className="block font-medium">{t.name}</span>
                  <span className="text-fg-muted text-xs">{t.description}</span>
                </button>
              ))}
            </div>
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!name.trim() || create.isPending}
            onClick={() =>
              create.mutate({
                name,
                owner,
                template: template as "standard",
              })
            }
          >
            {create.isPending ? "Creating…" : "Create map"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
