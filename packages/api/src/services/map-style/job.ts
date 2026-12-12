// The queued side of Ask AI: claims a MapStyleJob, runs it, and stores what came out. Never
// retried (the person can simply ask again, and a retry would use another generation).

import type { Db, Prisma } from "@actiontokens/db";

import { runMapStyleJob } from "./run";

export async function processMapStyleJob(db: Db, id: string) {
  const { count } = await db.mapStyleJob.updateMany({
    where: { id, status: "QUEUED" },
    data: { status: "RUNNING" },
  });
  if (count !== 1) return { id, outcome: "SKIPPED" as const };
  try {
    const result = await runMapStyleJob(db, id);
    // The steps the run wrote while it worked stay with the result.
    const row = await db.mapStyleJob.findUnique({ where: { id }, select: { result: true } });
    const steps = (row?.result as { steps?: unknown } | null)?.steps ?? [];
    await db.mapStyleJob.update({
      where: { id },
      data: {
        status: "SUCCEEDED",
        result: { ...result, steps } as unknown as Prisma.InputJsonValue,
      },
    });
    return { id, outcome: "DONE" as const };
  } catch (error) {
    console.error("[map-style] run failed", { id, error });
    await db.mapStyleJob.update({
      where: { id },
      data: {
        status: "FAILED",
        error: error instanceof Error ? error.message.slice(0, 500) : "failed",
      },
    });
    return { id, outcome: "FAILED" as const };
  }
}
