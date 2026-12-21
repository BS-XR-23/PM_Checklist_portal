import "server-only";
import { prisma } from "@/lib/prisma";
import { toSprintsForTotals } from "@/lib/calculations";
import { deliveryIndices } from "@/lib/project-health";
import { snapshotWeekOf } from "@/lib/health-snapshot-core";
import { dayKey, notify, projectPmUserIds } from "@/lib/notify";
import { healthWorseAlert, previousWeekOf, spiFallingAlert, spiFallingStreak, worsenedTwoWeeksRunning } from "@/lib/health-trend-core";

/** The Portfolio's roles: they watch every project, so they hear early warnings too. */
const PORTFOLIO_ROLES = ["ADMIN", "TPM", "PROGRAM_MANAGER"] as const;

/**
 * Early warnings (roadmap P2.6), daily: alerts a project's PMs and the
 * Portfolio's viewers when
 *  - SPI has fallen three closed sprints in a row, once per closed sprint
 *    while it keeps falling;
 *  - health got worse two weeks running in the weekly snapshots, once per week.
 * Active projects only. The dedupe keys make re-running harmless.
 */
export async function runHealthWarnings(now: Date = new Date(), timeZone?: string): Promise<string> {
  const thisWeek = snapshotWeekOf(now, timeZone);
  const since = new Date(`${previousWeekOf(previousWeekOf(previousWeekOf(thisWeek)))}T00:00:00Z`);
  const [projects, watchers] = await Promise.all([
    prisma.project.findMany({
      where: { status: "ACTIVE", deletedAt: null },
      select: {
        id: true,
        name: true,
        sprints: { orderBy: { startDate: "asc" }, include: { tasks: true } },
        healthSnapshots: { where: { weekOf: { gte: since } }, select: { weekOf: true, rag: true, reasons: true } },
      },
    }),
    prisma.user.findMany({ where: { isActive: true, role: { in: [...PORTFOLIO_ROLES] } }, select: { id: true } }),
  ]);
  const watcherIds = watchers.map((u) => u.id);

  let spiWarnings = 0;
  let healthWarnings = 0;
  let created = 0;
  let emailed = 0;
  for (const p of projects) {
    const recipients = async () => [...(await projectPmUserIds(p.id)), ...watcherIds];

    const streak = spiFallingStreak(deliveryIndices(toSprintsForTotals(p.sprints)).spiHistory, now);
    if (streak) {
      spiWarnings++;
      const r = await notify({
        userIds: await recipients(),
        projectId: p.id,
        type: "HEALTH_WARNING",
        ...spiFallingAlert(p.name, streak),
        href: `/projects/${p.id}/delivery`,
        dedupeKey: `spi-falling:${p.id}:${dayKey(streak.endDate)}`,
      });
      created += r.created;
      emailed += r.emailed;
    }

    const weeks = worsenedTwoWeeksRunning(
      p.healthSnapshots.map((s) => ({ weekOf: s.weekOf.toISOString().slice(0, 10), rag: s.rag, reasons: s.reasons })),
      thisWeek
    );
    if (weeks) {
      healthWarnings++;
      const r = await notify({
        userIds: await recipients(),
        projectId: p.id,
        type: "HEALTH_WARNING",
        ...healthWorseAlert(p.name, weeks),
        href: `/projects/${p.id}/dashboard`,
        dedupeKey: `health-worse:${p.id}:${weeks[2].weekOf}`,
      });
      created += r.created;
      emailed += r.emailed;
    }
  }

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return `Checked ${plural(projects.length, "active project")}: SPI falling on ${spiWarnings}, health worse two weeks running on ${healthWarnings}. Created ${plural(created, "new alert")}; emailed ${emailed}.`;
}
