import "server-only";
import { prisma } from "@/lib/prisma";
import { isMilestoneDone, milestoneDueDate } from "@/lib/milestones";
import { isDependencyOverdue, isUrgentDependency } from "@/lib/dependencies";
import { dayKey, notify, projectPmUserIds } from "@/lib/notify";

function daysAgo(d: Date, today: Date): number {
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((b - a) / 86_400_000);
}

function fmt(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Alerts each project's PMs once when a client milestone goes overdue, and
 * once when a High/Extreme dependency passes its expected date. The dedupe
 * key includes the due date, so a re-forecast milestone that slips again
 * alerts again, while re-running this job the same day never does.
 */
export async function runOverdueAlerts(today: Date = new Date()): Promise<string> {
  const activeProject = { status: "ACTIVE" as const, deletedAt: null };
  const [milestones, dependencies] = await Promise.all([
    prisma.milestone.findMany({ where: { project: activeProject }, select: { id: true, name: true, status: true, plannedDate: true, forecastDate: true, projectId: true } }),
    prisma.dependencyItem.findMany({
      where: { project: activeProject, status: { not: "Done" }, expectedDate: { not: null } },
      select: { id: true, description: true, status: true, priority: true, expectedDate: true, responsible: true, projectId: true },
    }),
  ]);

  const pmCache = new Map<string, string[]>();
  const pmsOf = async (projectId: string) => {
    if (!pmCache.has(projectId)) pmCache.set(projectId, await projectPmUserIds(projectId));
    return pmCache.get(projectId) as string[];
  };

  let created = 0;
  let emailed = 0;
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  for (const m of milestones) {
    const due = milestoneDueDate(m);
    if (!due || isMilestoneDone(m) || due >= midnight) continue;
    const late = daysAgo(due, today);
    const r = await notify({
      userIds: await pmsOf(m.projectId),
      projectId: m.projectId,
      type: "MILESTONE_OVERDUE",
      title: `Milestone overdue: ${m.name}`,
      body: `It was due ${fmt(due)} (${late} day${late === 1 ? "" : "s"} ago). Mark it done, or re-forecast it with the client.`,
      href: `/projects/${m.projectId}/milestones`,
      dedupeKey: `milestone-overdue:${m.id}:${dayKey(due)}`,
    });
    created += r.created;
    emailed += r.emailed;
  }

  for (const d of dependencies) {
    if (!isUrgentDependency(d) || !isDependencyOverdue(d, today)) continue;
    const expected = d.expectedDate as Date;
    const r = await notify({
      userIds: await pmsOf(d.projectId),
      projectId: d.projectId,
      type: "DEPENDENCY_OVERDUE",
      title: `${d.priority} dependency overdue: ${d.description.slice(0, 80)}`,
      body: `Waiting on ${d.responsible?.trim() || "someone outside the team"}; expected ${fmt(expected)}.`,
      href: `/projects/${d.projectId}/dependencies`,
      dedupeKey: `dependency-overdue:${d.id}:${dayKey(expected)}`,
    });
    created += r.created;
    emailed += r.emailed;
  }

  return `Created ${created} new alert${created === 1 ? "" : "s"}; emailed ${emailed}.`;
}
