"use client";

import {
  CalendarClock,
  ChevronDown,
  Loader2,
  MapPin,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";

import { Button } from "@actiontokens/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@actiontokens/ui/components/dialog";
import { Input } from "@actiontokens/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@actiontokens/ui/components/select";
import { Switch } from "@actiontokens/ui/components/switch";
import { ConfirmDialog } from "@actiontokens/ui/patterns/confirm-dialog";
import { EmptyState } from "@actiontokens/ui/patterns/empty-state";
import { PageBody, PageHeader } from "@actiontokens/ui/patterns/page-header";
import { StatusPill } from "@actiontokens/ui/patterns/status-pill";

import { MapPicker } from "~/features/pins/map-kit/map-picker";
import { timeAgo } from "~/lib/format";
import { api, type RouterOutputs } from "~/trpc/react";

import { AiCostNote } from "../ai/shared";

type Watch = RouterOutputs["admin"]["eventFinder"]["list"][number];
type Summary = {
  found: number;
  upcoming: number;
  placed: number;
  outside: number;
  duplicates: number;
  overLimit: number;
  failed?: number;
  pinned: number;
  pins: { title: string; startDate: string; endDate: string; venue?: string }[];
  error?: string;
};

const NONE = "none";
const hourLabel = (hour: number) =>
  `${hour % 12 === 0 ? 12 : hour % 12}:00 ${hour < 12 ? "AM" : "PM"}`;

const zones = () => {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return ["America/Chicago", "America/New_York", "America/Los_Angeles", "UTC"];
  }
};

/** One line saying what the last run did. */
function summaryLine(summary: Summary | null) {
  if (!summary) return "Hasn't run yet";
  if (summary.error) return `Failed: ${summary.error}`;
  const parts = [`Found ${summary.found}`, `pinned ${summary.pinned}`];
  if (summary.duplicates) parts.push(`${summary.duplicates} already there`);
  if (summary.outside) parts.push(`${summary.outside} outside the area`);
  if (summary.failed) parts.push(`${summary.failed} couldn't be pinned`);
  if (summary.overLimit) parts.push(`${summary.overLimit} left for tomorrow`);
  return parts.join(" · ");
}

/** Admin › Event finder: a daily event search per organization and area; the worker drops live pins. */
export function EventFinderView() {
  const utils = api.useUtils();
  const list = api.admin.eventFinder.list.useQuery(undefined, { refetchOnWindowFocus: false });
  const [editing, setEditing] = useState<Watch | "new" | null>(null);
  const [removing, setRemoving] = useState<Watch | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [running, setRunning] = useState<{ watchId: string; jobId: string } | null>(null);
  /** The run just finished here, for its cost line. */
  const [lastRun, setLastRun] = useState<{ watchId: string; jobId: string; done?: string } | null>(
    null,
  );

  const refresh = () => void utils.admin.eventFinder.list.invalidate();
  const setActive = api.admin.eventFinder.setActive.useMutation({
    onSuccess: refresh,
    onError: (error) => toast.error(error.message),
  });
  const remove = api.admin.eventFinder.remove.useMutation({
    onSuccess: () => {
      toast.success("Event search deleted");
      setRemoving(null);
      refresh();
    },
    onError: (error) => toast.error(error.message),
  });
  const runNow = api.admin.eventFinder.runNow.useMutation({
    onSuccess: (job, input) => setRunning({ watchId: input.id, jobId: job.jobId }),
    onError: (error) => toast.error(error.message),
  });
  const status = api.admin.eventFinder.runStatus.useQuery(
    { jobId: running?.jobId ?? "" },
    {
      enabled: Boolean(running),
      refetchInterval: (query) =>
        query.state.data && ["SUCCEEDED", "FAILED"].includes(query.state.data.status)
          ? false
          : 2000,
    },
  );
  const finished = status.data?.status;
  useEffect(() => {
    if (!running || (finished !== "SUCCEEDED" && finished !== "FAILED")) return;
    const result = status.data?.result as Summary | null;
    if (finished === "FAILED" || result?.error)
      toast.error(result?.error ?? status.data?.error ?? "The search failed");
    // Success shows as the cost toast, with this title.
    setLastRun({
      watchId: running.watchId,
      jobId: running.jobId,
      done:
        finished === "FAILED" || result?.error
          ? undefined
          : `Pinned ${result?.pinned ?? 0} new event${result?.pinned === 1 ? "" : "s"}`,
    });
    setRunning(null);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  return (
    <PageBody className="grid gap-6">
      <PageHeader
        title="Event finder"
        description="Every day, find upcoming events in an area and drop a live event pin for an organization at each venue. The same event is never pinned twice."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> New search
          </Button>
        }
      />
      <div>
        {list.data && list.data.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="No event searches yet"
            description="Pick an organization and an area. The search runs once a day and pins what it finds."
            action={<Button onClick={() => setEditing("new")}>New search</Button>}
          />
        ) : (
          <ul className="grid gap-3">
            {(list.data ?? []).map((watch) => {
              const last = watch.lastRunSummary as Summary | null;
              const busy = running?.watchId === watch.id;
              return (
                <li key={watch.id} className="bg-card rounded-xl border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">{watch.organization.name}</p>
                        <StatusPill tone={watch.active ? "success" : "neutral"}>
                          {watch.active ? "Daily" : "Paused"}
                        </StatusPill>
                      </div>
                      <p className="text-fg-muted mt-1 flex items-center gap-1 text-sm">
                        <MapPin className="size-3.5" /> {watch.areaName} · within {watch.radiusKm}{" "}
                        km
                        {watch.layer ? ` · layer ${watch.layer.name}` : ""}
                      </p>
                      <p className="text-fg-muted mt-0.5 text-xs">
                        {watch.interests.length
                          ? watch.interests.join(", ")
                          : "All kinds of events"}
                        {" · "}
                        {hourLabel(watch.runHour)} {watch.timeZone} · up to {watch.maxPinsPerRun} a
                        day · {watch.pinnedTotal} pinned so far
                      </p>
                      <p
                        className={`mt-1 text-xs ${last?.error ? "text-destructive" : "text-fg-muted"}`}
                      >
                        {summaryLine(last)}
                        {watch.lastRunAt ? ` · ${timeAgo(watch.lastRunAt)}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {lastRun?.watchId === watch.id && !busy && (
                        <AiCostNote
                          target={{ since: new Date(0), jobId: lastRun.jobId }}
                          done={lastRun.done}
                        />
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy || runNow.isPending}
                        onClick={() => runNow.mutate({ id: watch.id })}
                      >
                        {busy ? <Loader2 className="animate-spin" /> : <Play />}
                        {busy ? "Searching…" : "Run now"}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={setActive.isPending}
                        onClick={() => setActive.mutate({ id: watch.id, active: !watch.active })}
                      >
                        {watch.active ? <Pause /> : <Play />}
                        {watch.active ? "Pause" : "Resume"}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setEditing(watch)}>
                        <Pencil /> Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Delete"
                        onClick={() => setRemoving(watch)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="text-fg-muted mt-3 flex items-center gap-1 text-xs hover:underline"
                    onClick={() => setOpen(open === watch.id ? null : watch.id)}
                  >
                    <ChevronDown
                      className={`size-3.5 transition-transform ${open === watch.id ? "rotate-180" : ""}`}
                    />
                    Events it pinned
                  </button>
                  {open === watch.id && <Found id={watch.id} timeZone={watch.timeZone} />}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {editing && (
        <WatchDialog
          watch={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(next) => !next && setRemoving(null)}
        title="Delete this event search?"
        description="Pins it already dropped stay and end with their events. Events it found won't be remembered, so a new search could pin them again."
        busy={remove.isPending}
        onConfirm={() => removing && remove.mutate({ id: removing.id })}
      />
    </PageBody>
  );
}

const PIN_STATUS = { live: "Live", ended: "Ended", deleted: "Pin deleted" } as const;

/** What a search pinned, newest first. */
function Found({ id, timeZone }: { id: string; timeZone: string }) {
  const found = api.admin.eventFinder.found.useQuery({ id, limit: 50 });
  if (found.isLoading) return <p className="text-fg-muted mt-2 text-sm">Loading…</p>;
  if (!found.data?.length) return <p className="text-fg-muted mt-2 text-sm">Nothing pinned yet.</p>;
  return (
    <ul className="mt-2 divide-y rounded-lg border text-sm">
      {found.data.map((row) => (
        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{row.title}</p>
            <p className="text-fg-muted truncate text-xs">
              {new Date(row.startDate).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
                timeZone,
              })}
              {row.address ? ` · ${row.address}` : ""}
            </p>
          </div>
          <span className="text-fg-muted text-xs">{PIN_STATUS[row.pinStatus]}</span>
        </li>
      ))}
    </ul>
  );
}

/** Create or change a search. Its centre is picked on the map, else looked up from its name. */
function WatchDialog({
  watch,
  onClose,
  onSaved,
}: {
  watch: Watch | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const organizations = api.admin.artists.list.useQuery({ status: "APPROVED" });
  const [organizationId, setOrganizationId] = useState(watch?.organizationId ?? "");
  const [areaName, setAreaName] = useState(watch?.areaName ?? "");
  // The centre of the search; until one is picked, the typed name is looked up on save.
  const [center, setCenter] = useState(
    watch ? { lat: watch.latitude, lng: watch.longitude } : null,
  );
  const [radiusKm, setRadiusKm] = useState(String(watch?.radiusKm ?? 25));
  const [interests, setInterests] = useState(watch?.interests.join(", ") ?? "");
  const [maxPins, setMaxPins] = useState(String(watch?.maxPinsPerRun ?? 10));
  const [runHour, setRunHour] = useState(String(watch?.runHour ?? 6));
  // The area's zone, not the admin's: events end at midnight there. Wadzzo's default too.
  const [timeZone, setTimeZone] = useState(watch?.timeZone ?? "America/Chicago");
  const [claimLimit, setClaimLimit] = useState(String(watch?.claimLimit ?? 0));
  const [autoCollect, setAutoCollect] = useState(watch?.autoCollect ?? false);
  const [layerId, setLayerId] = useState(watch?.layerId ?? NONE);
  const layers = api.admin.eventFinder.layers.useQuery(
    { organizationId },
    { enabled: Boolean(organizationId) },
  );
  const allZones = useMemo(() => zones(), []);
  const save = api.admin.eventFinder.save.useMutation({
    onSuccess: () => {
      toast.success(
        watch ? "Saved. It runs on the next look." : "Added. It runs on the next look.",
      );
      onSaved();
    },
    onError: (error) => toast.error(error.message),
  });

  const submit = () =>
    save.mutate({
      id: watch?.id,
      organizationId,
      areaName,
      latitude: center?.lat,
      longitude: center?.lng,
      radiusKm: Number(radiusKm),
      interests: interests
        .split(",")
        .map((interest) => interest.trim())
        .filter(Boolean),
      maxPinsPerRun: Number(maxPins),
      runHour: Number(runHour),
      timeZone,
      claimLimit: Number(claimLimit),
      autoCollect,
      layerId: layerId === NONE ? null : layerId,
      active: watch?.active ?? true,
    });

  const field = "grid gap-1.5 text-sm font-medium";
  return (
    <Dialog open onOpenChange={(next) => !next && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>{watch ? "Edit event search" : "New event search"}</DialogTitle>
            <DialogDescription>
              Pins appear live (no review), exactly at each venue, until the event ends.
            </DialogDescription>
          </DialogHeader>

          <label className={field}>
            Organization
            <Select
              value={organizationId || undefined}
              onValueChange={(next) => {
                setOrganizationId(next);
                setLayerId(NONE);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Choose an organization" />
              </SelectTrigger>
              <SelectContent>
                {(organizations.data ?? []).map((organization) => (
                  <SelectItem key={organization.id} value={organization.id}>
                    {organization.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <div className="grid gap-1.5">
            <p className="text-sm font-medium">Where</p>
            <p className="text-fg-muted text-xs">
              Search for the town or click its centre; only events within the radius get a pin.
            </p>
            <MapPicker
              value={center}
              radiusMetres={Number(radiusKm) >= 1 ? Number(radiusKm) * 1000 : undefined}
              onChange={setCenter}
              // Far enough out to see the whole radius.
              zoom={Math.max(3, 13 - Math.log2(Math.max(1, Number(radiusKm) || 1)))}
              onPlace={(name, address) => {
                // With its state and country: "Davenport" alone names several towns.
                if (!areaName.trim())
                  setAreaName([name, address].filter(Boolean).join(", ").slice(0, 120));
              }}
              showInputs={false}
            />
          </div>
          <label className={field}>
            Area name to search
            <Input
              value={areaName}
              maxLength={120}
              placeholder="Davenport, IA"
              onChange={(event) => setAreaName(event.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={field}>
              Radius (km)
              <Input
                type="number"
                min={1}
                max={150}
                value={radiusKm}
                onChange={(event) => setRadiusKm(event.target.value)}
              />
            </label>
            <label className={field}>
              Pins per day (most)
              <Input
                type="number"
                min={1}
                max={50}
                value={maxPins}
                onChange={(event) => setMaxPins(event.target.value)}
              />
            </label>
          </div>
          <label className={field}>
            What to look for
            <Input
              value={interests}
              placeholder="Leave empty for all kinds of events"
              onChange={(event) => setInterests(event.target.value)}
            />
            <span className="text-fg-muted text-xs font-normal">
              Separate with commas, e.g. live music, farmers markets.
            </span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={field}>
              Runs daily at
              <Select value={runHour} onValueChange={setRunHour}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 24 }, (_, hour) => (
                    <SelectItem key={hour} value={String(hour)}>
                      {hourLabel(hour)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className={field}>
              Time zone
              <Select value={timeZone} onValueChange={setTimeZone}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(allZones.includes(timeZone) ? allZones : [timeZone, ...allZones]).map(
                    (zone) => (
                      <SelectItem key={zone} value={zone}>
                        {zone}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
              <span className="text-fg-muted text-xs font-normal">
                The area&apos;s own zone: pins end at midnight there.
              </span>
            </label>
          </div>
          <label className={field}>
            Map layer
            <Select value={layerId} onValueChange={setLayerId} disabled={!organizationId}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No layer (regular map)</SelectItem>
                {(layers.data ?? []).map((layer) => (
                  <SelectItem key={layer.id} value={layer.id}>
                    {layer.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <div className="grid grid-cols-2 items-end gap-3">
            <label className={field}>
              Collections per pin
              <Input
                type="number"
                min={0}
                value={claimLimit}
                onChange={(event) => setClaimLimit(event.target.value)}
              />
              <span className="text-fg-muted text-xs font-normal">0 is unlimited.</span>
            </label>
            <label className="flex items-center gap-2 pb-6 text-sm font-medium">
              <Switch checked={autoCollect} onCheckedChange={setAutoCollect} />
              Auto-collect
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!organizationId || areaName.trim().length < 2 || save.isPending}
            >
              {save.isPending && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
