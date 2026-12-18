import "server-only";
import { prisma } from "@/lib/prisma";
import { snapshotWeekOf } from "@/lib/health-snapshot-core";
import { healthTrend, previousWeekOf, type HealthPoint, type HealthTrend, type SnapshotPoint } from "@/lib/health-trend-core";

function timeZone(): string | undefined {
  return process.env.APP_TIME_ZONE || undefined;
}

/** Each project's snapshot for last week (the week before the current one). */
export async function loadLastWeekSnapshots(projectIds: string[], now: Date = new Date()): Promise<Map<string, SnapshotPoint>> {
  if (projectIds.length === 0) return new Map();
  const lastWeek = previousWeekOf(snapshotWeekOf(now, timeZone()));
  const rows = await prisma.healthSnapshot.findMany({
    where: { projectId: { in: projectIds }, weekOf: new Date(`${lastWeek}T00:00:00Z`) },
    select: { projectId: true, rag: true, reasons: true },
  });
  return new Map(rows.map((r) => [r.projectId, { weekOf: lastWeek, rag: r.rag, reasons: r.reasons }]));
}

/** One project's live health against last week's snapshot. */
export async function loadHealthTrend(projectId: string, now: HealthPoint, today: Date = new Date()): Promise<HealthTrend | null> {
  const last = await loadLastWeekSnapshots([projectId], today);
  return healthTrend(now, last.get(projectId));
}
