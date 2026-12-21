import "server-only";
import { prisma } from "@/lib/prisma";
import { buildBenchmarks, clientBenchmark, type Benchmarks, type ClosedSprint, type FinishedTask } from "@/lib/benchmarks-core";

/**
 * Every project's finished tasks and closed sprints, archived projects
 * included and deleted ones not, as benchmarks: totals only, no project
 * names or people. `clientId` adds that client's own record — for those who
 * may see client pages.
 */
export async function loadBenchmarks(clientId: string | null = null): Promise<{ benchmarks: Benchmarks; client: ReturnType<typeof clientBenchmark> }> {
  // Projects apart from tasks: a join would repeat them on every row.
  const projects = await prisma.project.findMany({ where: { deletedAt: null }, select: { id: true, projectType: true, clientId: true } });
  const byId = new Map(projects.map((p) => [p.id, p]));
  const [tasks, sprints] = await Promise.all([
    prisma.wbsTask.findMany({ where: { pctComplete: { gte: 1 }, storyPoints: { gt: 0 } }, select: { projectId: true, title: true, storyPoints: true, actualHours: true } }),
    prisma.sprint.findMany({ where: { closedAt: { not: null } }, select: { projectId: true, frozenPlannedPoints: true, frozenEarnedPoints: true } }),
  ]);
  const finished: FinishedTask[] = [];
  for (const t of tasks) {
    const p = byId.get(t.projectId);
    if (p) finished.push({ projectId: p.id, projectType: p.projectType, clientId: p.clientId, title: t.title, points: t.storyPoints, hours: t.actualHours });
  }
  const closed: ClosedSprint[] = [];
  for (const s of sprints) {
    const p = byId.get(s.projectId);
    if (p) closed.push({ projectType: p.projectType, clientId: p.clientId, planned: s.frozenPlannedPoints ?? 0, earned: s.frozenEarnedPoints ?? 0 });
  }
  return { benchmarks: buildBenchmarks(finished, closed), client: clientId ? clientBenchmark(finished, closed, clientId) : null };
}
