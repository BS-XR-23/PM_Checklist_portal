import "server-only";
import { prisma } from "@/lib/prisma";
import { writeAudit, type CurrentUser } from "@/lib/rbac";
import { planJiraImport, type ImportPlan, type JiraRow } from "@/lib/jira-import";
import { newSprintProblem, type NewSprint } from "@/lib/jira-new-sprint";
import { assignTaskToSprintAs, createSprintAs, updateTaskProgressAs, updateWbsTaskAs } from "@/lib/delivery-core";
import { parseDateInput } from "@/lib/format";

// Jira changes onto the project's WBS tasks, shared by the CSV re-import
// (Phase 3, a person) and the live sync (Phase 4, the System actor). Both
// work the plan out from fresh data with planJiraImport and save through the
// same task operations, so sprint snapshots and audit lines are identical.

/**
 * The plan for these Jira rows against the project as it is now. `withSprints`
 * previews it as if those missing sprints had been created.
 */
export async function planForProject(projectId: string, rows: JiraRow[], options: { titles?: boolean; withSprints?: string[] } = {}): Promise<ImportPlan> {
  const [tasks, sprints, engagements] = await Promise.all([
    prisma.wbsTask.findMany({ where: { projectId }, select: { id: true, wbsNumber: true, title: true, storyPoints: true, pctComplete: true, actualHours: true, sprintId: true, personId: true } }),
    prisma.sprint.findMany({ where: { projectId }, select: { id: true, name: true, closedAt: true } }),
    prisma.projectEngagement.findMany({ where: { projectId, personId: { not: null } }, select: { person: { select: { id: true, name: true } } } }),
  ]);
  const people = Array.from(new Map(engagements.flatMap((e) => (e.person ? [[e.person.id, e.person] as const] : []))).values());
  const existing = sprints.map((s) => ({ id: s.id, name: s.name, closed: !!s.closedAt }));
  const plan = planJiraImport(rows, tasks, existing, people, options);
  const wanted = new Set(options.withSprints?.map(sprintKey));
  const pretend = plan.missingSprints.filter((s) => wanted.has(sprintKey(s.name))).map((s) => ({ id: `new:${s.name}`, name: s.name, closed: false }));
  if (!pretend.length) return plan;
  return { ...planJiraImport(rows, tasks, [...existing, ...pretend], people, options), missingSprints: plan.missingSprints };
}

const sprintKey = (name: string) => name.trim().toLowerCase();

/**
 * Adds the missing sprints the person gave dates for, as drafts. Only ones the
 * file mentions and the project still lacks; everything is checked before the
 * first is saved.
 */
export async function createMissingSprints(actor: CurrentUser, projectId: string, plan: ImportPlan, wanted: NewSprint[], via: string): Promise<number> {
  const byName = new Map(wanted.map((s) => [sprintKey(s.name), s]));
  const create = plan.missingSprints.flatMap((m) => {
    const dates = byName.get(sprintKey(m.name));
    return dates ? [{ ...dates, name: m.name }] : [];
  });
  for (const s of create) {
    const problem = newSprintProblem(s);
    if (problem) throw new Error(problem);
  }
  for (const s of create) await createSprintAs(actor, projectId, s.name, parseDateInput(s.startDate)!, parseDateInput(s.endDate)!, via);
  return create.length;
}

export type ApplyResult = { updated: number; created: number; failed: string[] };

/**
 * Saves the plan. `via` ends each audit line (" from Jira"), so the Activity
 * log says where a change came from. One task failing doesn't stop the rest.
 */
export async function applyJiraPlan(actor: CurrentUser, projectId: string, plan: ImportPlan, options: { createNew: boolean; via: string }): Promise<ApplyResult> {
  let updated = 0;
  const failed: string[] = [];
  const via = options.via;

  for (const u of plan.updates) {
    const s = u.set;
    if (Object.keys(s).length === 0) continue;
    try {
      // Sprint first: progress is tracked against the sprint the task lands in.
      if (s.sprintId) await assignTaskToSprintAs(actor, u.taskId, s.sprintId, via);
      if (s.title !== undefined || s.storyPoints !== undefined) {
        await updateWbsTaskAs(actor, u.taskId, { ...(s.title !== undefined ? { title: s.title } : {}), ...(s.storyPoints !== undefined ? { storyPoints: s.storyPoints } : {}) }, `Updated a WBS task${via}`);
      }
      const inSprint = !!s.sprintId || !!(await prisma.wbsTask.findUnique({ where: { id: u.taskId }, select: { sprintId: true } }))?.sprintId;
      if (s.pctComplete !== undefined || s.actualHours !== undefined || (s.personId && inSprint)) {
        await updateTaskProgressAs(
          actor,
          u.taskId,
          {
            ...(s.pctComplete !== undefined ? { pctComplete: s.pctComplete } : {}),
            ...(s.actualHours !== undefined ? { actualHours: s.actualHours } : {}),
            ...(s.personId ? { personId: s.personId } : {}),
          },
          `Updated a task's tracked progress${via}`
        );
      } else if (s.personId) {
        await updateWbsTaskAs(actor, u.taskId, { personId: s.personId }, `Updated a WBS task${via}`);
      }
      updated++;
    } catch (err) {
      failed.push(`${u.key}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let created = 0;
  if (options.createNew && plan.newIssues.length) {
    // Re-checked against the table so a sync that overlaps another never adds the same key twice.
    const existing = new Set(
      (await prisma.wbsTask.findMany({ where: { projectId, wbsNumber: { in: plan.newIssues.map((i) => i.key) } }, select: { wbsNumber: true } })).map((t) => t.wbsNumber.toUpperCase())
    );
    const fresh = plan.newIssues.filter((i) => !existing.has(i.key.toUpperCase()));
    if (fresh.length) {
      await prisma.wbsTask.createMany({ data: fresh.map((i) => ({ projectId, wbsNumber: i.key, title: i.summary || i.key, storyPoints: i.storyPoints ?? 0 })) });
      created = fresh.length;
      await writeAudit({ actor, projectId, action: "create", entityType: "WbsTask", summary: `Added ${created} task(s)${via}: ${fresh.slice(0, 10).map((i) => i.key).join(", ")}${fresh.length > 10 ? "…" : ""}` });
    }
  }
  return { updated, created, failed };
}
