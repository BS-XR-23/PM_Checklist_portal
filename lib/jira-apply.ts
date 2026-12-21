import "server-only";
import { prisma } from "@/lib/prisma";
import { writeAudit, type CurrentUser } from "@/lib/rbac";
import { nameKey, planJiraImport, type ImportPlan, type JiraRow, type PlannedUpdate, type PlanOptions } from "@/lib/jira-import";
import { newSprintProblem, type NewSprint } from "@/lib/jira-new-sprint";
import { assignTaskToSprintAs, createSprintAs, updateTaskProgressAs, updateWbsTaskAs } from "@/lib/delivery-core";
import { parseSprintContributions } from "@/lib/calculations";
import { parseDateInput } from "@/lib/format";
import { UserError } from "@/lib/user-error";

// Jira changes onto the project's WBS tasks, shared by the CSV re-import
// (Phase 3, a person) and the live sync (Phase 4, the System actor). Both
// work the plan out from fresh data with planJiraImport and save through the
// same task operations, so sprint snapshots and audit lines are identical.

/**
 * The plan for these Jira rows against the project as it is now. `withSprints`
 * and `withPeople` (People ids) preview it as if those missing sprints had been
 * created and those people were on the team.
 */
export async function planForProject(projectId: string, rows: JiraRow[], options: PlanOptions & { withSprints?: string[]; withPeople?: string[] } = {}): Promise<ImportPlan> {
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
  const joining = options.withPeople?.length ? await prisma.person.findMany({ where: { id: { in: options.withPeople } }, select: { id: true, name: true } }) : [];
  if (!pretend.length && !joining.length) return plan;
  // Still listed as missing, so they can be unticked again.
  return { ...planJiraImport(rows, tasks, [...existing, ...pretend], [...people, ...joining], options), missingSprints: plan.missingSprints, missingPeople: plan.missingPeople };
}

export type MissingPerson = {
  name: string;
  tasks: number;
  /** Their People record, when exactly one has this name. */
  person: { id: string; name: string; title: string | null; hasAccount: boolean } | null;
  /** More than one People record has this name. */
  ambiguous: boolean;
};

/** The assignees who aren't on the team, matched by name with the People list. */
export async function findMissingPeople(plan: ImportPlan): Promise<MissingPerson[]> {
  if (!plan.missingPeople.length) return [];
  const all = await prisma.person.findMany({ select: { id: true, name: true, title: true, userId: true } });
  return plan.missingPeople.map((m) => {
    const matches = all.filter((p) => nameKey(p.name) === nameKey(m.name));
    const p = matches.length === 1 ? matches[0] : null;
    return { ...m, person: p && { id: p.id, name: p.name, title: p.title, hasAccount: !!p.userId }, ambiguous: matches.length > 1 };
  });
}

const sprintKey = (name: string) => name.trim().toLowerCase();

/** The ticked sprints the project really lacks. Throws when one's dates are wrong. */
export function checkNewSprints(plan: ImportPlan, wanted: NewSprint[]): NewSprint[] {
  const byName = new Map(wanted.map((s) => [sprintKey(s.name), s]));
  const create = plan.missingSprints.flatMap((m) => {
    const dates = byName.get(sprintKey(m.name));
    return dates ? [{ ...dates, name: m.name }] : [];
  });
  for (const s of create) {
    const problem = newSprintProblem(s);
    if (problem) throw new UserError(problem);
  }
  return create;
}

/**
 * Adds the missing sprints the person gave dates for, as drafts. Only ones the
 * file mentions and the project still lacks; everything is checked before the
 * first is saved.
 */
export async function createMissingSprints(actor: CurrentUser, projectId: string, plan: ImportPlan, wanted: NewSprint[], via: string): Promise<number> {
  const create = checkNewSprints(plan, wanted);
  for (const s of create) await createSprintAs(actor, projectId, s.name, parseDateInput(s.startDate)!, parseDateInput(s.endDate)!, via);
  return create.length;
}

export type ApplyResult = { updated: number; created: number; failed: string[] };

/** How many tasks are saved at once: each takes several queries, and the app shares a pool of 5 connections. */
const PARALLEL = 3;

/**
 * Splits the updates into those that can be saved side by side and those that
 * can't: moving a task out of a started sprint, or into a sprint it once left,
 * rewrites that sprint's record of departed tasks, so those go one by one.
 */
async function splitUpdates(updates: PlannedUpdate[]): Promise<{ together: PlannedUpdate[]; oneByOne: PlannedUpdate[]; sprintOf: Map<string, string | null> }> {
  const tasks = await prisma.wbsTask.findMany({ where: { id: { in: updates.map((u) => u.taskId) } }, select: { id: true, sprintId: true, sprint: { select: { startedAt: true } } } });
  const targets = await prisma.sprint.findMany({ where: { id: { in: updates.flatMap((u) => u.set.sprintId ?? []) } }, select: { id: true, departedTaskSnapshot: true } });
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const hasDepartures = new Set(targets.filter((s) => parseSprintContributions(s.departedTaskSnapshot).length > 0).map((s) => s.id));
  const rewrites = (u: PlannedUpdate) => !!u.set.sprintId && (!!byId.get(u.taskId)?.sprint?.startedAt || hasDepartures.has(u.set.sprintId));
  return { together: updates.filter((u) => !rewrites(u)), oneByOne: updates.filter(rewrites), sprintOf: new Map(tasks.map((t) => [t.id, t.sprintId])) };
}

/**
 * Saves the plan. `via` ends each audit line (" from Jira"), so the Activity
 * log says where a change came from. One task failing doesn't stop the rest.
 */
export async function applyJiraPlan(actor: CurrentUser, projectId: string, plan: ImportPlan, options: { via: string }): Promise<ApplyResult> {
  let updated = 0;
  const failed: string[] = [];
  const via = options.via;
  const { together, oneByOne, sprintOf } = await splitUpdates(plan.updates.filter((u) => Object.keys(u.set).length > 0));

  const save = async (u: PlannedUpdate) => {
    const s = u.set;
    try {
      // Sprint first: progress is tracked against the sprint the task lands in.
      if (s.sprintId) await assignTaskToSprintAs(actor, u.taskId, s.sprintId, via);
      if (s.title !== undefined || s.storyPoints !== undefined) {
        await updateWbsTaskAs(actor, u.taskId, { ...(s.title !== undefined ? { title: s.title } : {}), ...(s.storyPoints !== undefined ? { storyPoints: s.storyPoints } : {}) }, `Updated a WBS task${via}`);
      }
      const inSprint = !!s.sprintId || !!sprintOf.get(u.taskId);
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
  };
  let next = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (next < together.length) await save(together[next++]);
    })
  );
  for (const u of oneByOne) await save(u);

  return { updated, created: await addNewTasks(actor, projectId, plan, via), failed };
}

/**
 * Adds the new issues with their points, sprint, assignee and progress in one
 * go. The plan has checked that each sprint is open and each person is on the
 * team. A new task has no earlier hours, so all of them count in its sprint.
 */
async function addNewTasks(actor: CurrentUser, projectId: string, plan: ImportPlan, via: string): Promise<number> {
  const adding = plan.newIssues.filter((i) => i.add);
  if (!adding.length) return 0;
  // Re-checked against the table so a sync that overlaps another never adds the same key twice.
  const existing = new Set(
    (await prisma.wbsTask.findMany({ where: { projectId, wbsNumber: { in: adding.map((i) => i.key), mode: "insensitive" } }, select: { wbsNumber: true } })).map((t) => t.wbsNumber.toUpperCase())
  );
  const fresh = adding.filter((i) => !existing.has(i.key.toUpperCase()));
  if (!fresh.length) return 0;
  const people = await prisma.person.findMany({ where: { id: { in: fresh.flatMap((i) => i.set.personId ?? []) } }, select: { id: true, name: true, competency: { select: { multiplier: true } } } });
  const personById = new Map(people.map((p) => [p.id, p]));
  await prisma.wbsTask.createMany({
    data: fresh.map((i) => {
      const person = i.set.personId ? personById.get(i.set.personId) : undefined;
      return {
        projectId,
        wbsNumber: i.key,
        title: i.summary.trim() || i.key,
        storyPoints: i.set.storyPoints ?? 0,
        sprintId: i.set.sprintId ?? null,
        pctComplete: i.set.pctComplete ?? 0,
        actualHours: i.set.actualHours ?? 0,
        personId: person?.id ?? null,
        personName: person?.name ?? null,
        competencyMultiplier: person?.competency?.multiplier ?? 1,
      };
    }),
  });
  await writeAudit({ actor, projectId, action: "create", entityType: "WbsTask", summary: `Added ${fresh.length} task(s)${via}: ${fresh.slice(0, 10).map((i) => i.key).join(", ")}${fresh.length > 10 ? "…" : ""}` });
  return fresh.length;
}
