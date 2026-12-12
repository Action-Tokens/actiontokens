// Ask AI in the map editor: queueing a request (plan, edits or a look at the map) and reading its
// progress back. The key is decided when the request is queued (routeForJob), so a refused one
// costs nothing and the worker needn't ask again; a request that can't be queued gives its free
// use back. The run itself is services/map-style.

import { refundJobRoute, routeForJob, type JobAiRoute } from "@actiontokens/ai";
import type { Db, Prisma } from "@actiontokens/db";
import { AppError, ErrorCodes } from "@actiontokens/errors";
import type {
  AgentStep,
  MapStylePayload,
  MapStyleResult,
} from "@actiontokens/map-style";

import { enqueueJob } from "../jobs/queue";

type Who = { userId: string; isAdmin: boolean };
type Extras = Pick<MapStylePayload, "history" | "palette" | "scope">;

/** The person's extra inputs for the worker, without empty lists. */
export const extras = (input: Extras): Extras => ({
  ...(input.history?.length ? { history: input.history } : {}),
  ...(input.palette?.length ? { palette: input.palette } : {}),
  ...(input.scope?.length ? { scope: input.scope } : {}),
});

/** A plan made in the last hour, by this person, for this map and theme. */
const PLAN_TTL_MS = 60 * 60_000;

/**
 * Checks a plan job may be run without using another generation: the caller's own finished
 * plan for the same map and theme, recent, and not run before. Returns the request it planned.
 */
export async function usablePlan(
  db: Db,
  userId: string,
  planJobId: string,
  mapId: string,
  theme: "light" | "dark",
): Promise<string> {
  const job = await db.mapStyleJob.findUnique({
    where: { id: planJobId },
    select: { userId: true, status: true, payload: true, createdAt: true },
  });
  const payload = job?.payload as MapStylePayload | undefined;
  if (
    !job ||
    job.userId !== userId ||
    job.status !== "SUCCEEDED" ||
    payload?.mode !== "plan" ||
    payload.mapId !== mapId ||
    payload.theme !== theme ||
    Date.now() - job.createdAt.getTime() > PLAN_TTL_MS
  )
    throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
      message: "That plan has expired. Ask again.",
    });
  const used = await db.mapStyleJob.findFirst({
    where: { userId, payload: { path: ["planJobId"], equals: planJobId } },
    select: { id: true },
  });
  if (used)
    throw new AppError(ErrorCodes.RESOURCE_CONFLICT, {
      message: "That plan has already been run. Ask again.",
    });
  return payload.prompt;
}

/**
 * Queues one request. `operation` is "map.plan", "map.edit" or "map.look"; with `uncounted` it
 * doesn't use a free generation (running a plan the person reviewed).
 */
export async function queueMapStyle(
  db: Db,
  who: Who,
  operation: "map.plan" | "map.edit" | "map.look",
  build: (route: JobAiRoute) => MapStylePayload,
  opts: { uncounted?: boolean } = {},
) {
  const request = { ...who, slot: "map" as const, operation };
  const route = await routeForJob(db, request, { uncounted: opts.uncounted });
  try {
    const payload = build(route);
    const job = await db.mapStyleJob.create({
      data: {
        userId: who.userId,
        mapId: payload.mapId,
        payload: payload as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    // One attempt: the person can simply ask again, and a retry would use another generation.
    await enqueueJob(db, "map.style", { mapStyleJobId: job.id }, { maxAttempts: 1 });
    return { jobId: job.id };
  } catch (error) {
    await refundJobRoute(db, request, route);
    throw error;
  }
}

/** A run still going after this long was lost (the worker restarted). */
export const STYLE_STALL_MS = 10 * 60_000;

export type MapAiState = {
  status: "queued" | "processing" | "completed" | "failed";
  steps: AgentStep[];
  /** The finished run's result. */
  result: MapStyleResult | null;
  /** While a run made part by part is going: the parts done so far (`soFar` says how many). */
  partial: MapStyleResult | null;
  error?: string;
};

/** What the editor sees of a request: only the person who asked can read it. */
export async function pollMapStyle(
  db: Db,
  userId: string,
  jobId: string,
  now = new Date(),
): Promise<MapAiState> {
  const job = await db.mapStyleJob.findFirst({
    where: { id: jobId, userId },
    select: { status: true, result: true, updatedAt: true },
  });
  if (!job) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, { message: "Job not found" });
  const stored = (job.result ?? {}) as Partial<MapStyleResult> & {
    steps?: AgentStep[];
    partial?: MapStyleResult;
  };
  const steps = stored.steps ?? [];
  const running = job.status === "QUEUED" || job.status === "RUNNING";
  const stalled = running && now.getTime() - job.updatedAt.getTime() > STYLE_STALL_MS;
  if (stalled || job.status === "FAILED" || job.status === "CANCELED")
    return {
      status: "failed",
      steps,
      result: null,
      partial: null,
      error: "The AI couldn't finish that. Try again in a moment.",
    };
  if (job.status === "SUCCEEDED")
    return {
      status: "completed",
      steps,
      result: stored as unknown as MapStyleResult,
      partial: null,
    };
  return {
    status: job.status === "QUEUED" ? "queued" : "processing",
    steps,
    result: null,
    partial: stored.partial?.soFar ? stored.partial : null,
  };
}
