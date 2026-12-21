import "server-only";
import { prisma } from "@/lib/prisma";
import { writeAudit, type CurrentUser } from "@/lib/rbac";
import { liveSprintContribution, parseSprintContributions } from "@/lib/calculations";
import { UserError } from "@/lib/user-error";

// The task and sprint changes that both people and integrations make
// (Phase 4). The server actions in
// app/projects/[projectId]/delivery/delivery-actions.ts check the signed-in
// person's access and call these; the Jira sync calls them as the System
// actor. Either way the same sprint rules, snapshots and audit lines apply.
// Callers check access first: nothing here does.

async function resolvePerson(projectId: string, personId: string) {
  const person = await prisma.person.findUniqueOrThrow({ where: { id: personId }, include: { competency: true } });
  const engaged = await prisma.projectEngagement.findFirst({ where: { personId: person.id, projectId } });
  if (!engaged) throw new UserError(`${person.name} isn't on this project's staffing plan. Add them on Team → Staffing plan first.`);
  return person;
}

export async function updateWbsTaskAs(
  actor: CurrentUser,
  id: string,
  data: Partial<{ wbsNumber: string; title: string; storyPoints: number; personId: string | null }>,
  summary = "Updated a WBS task"
): Promise<void> {
  const existing = await prisma.wbsTask.findUniqueOrThrow({ where: { id } });

  let personFields: { personId?: string | null; personName?: string | null } = {};
  if (data.personId !== undefined) {
    if (data.personId === null) {
      personFields = { personId: null, personName: null };
    } else {
      const person = await resolvePerson(existing.projectId, data.personId);
      personFields = { personId: person.id, personName: person.name };
    }
  }

  await prisma.wbsTask.update({
    where: { id },
    data: {
      ...(data.wbsNumber !== undefined ? { wbsNumber: data.wbsNumber } : {}),
      ...(data.title !== undefined ? { title: data.title } : {}),
      ...(data.storyPoints !== undefined ? { storyPoints: data.storyPoints } : {}),
      ...personFields,
    },
  });

  await writeAudit({
    actor,
    projectId: existing.projectId,
    action: "update",
    entityType: "WbsTask",
    entityId: id,
    summary,
    diff: { before: existing, changes: data },
  });
}

/**
 * A task's tracked %complete / actual hours / assignee. Only meaningful once
 * committed to a sprint; locked once that sprint closes.
 */
export async function updateTaskProgressAs(
  actor: CurrentUser,
  taskId: string,
  data: Partial<{ pctComplete: number; actualHours: number; personId: string | null }>,
  summary = "Updated a task's tracked progress"
): Promise<void> {
  const existing = await prisma.wbsTask.findUniqueOrThrow({ where: { id: taskId } });

  if (!existing.sprintId) {
    throw new UserError("Commit this task to a sprint before tracking progress.");
  }
  const sprint = await prisma.sprint.findUniqueOrThrow({ where: { id: existing.sprintId } });
  if (sprint.closedAt) {
    throw new UserError("This task's sprint is closed and can no longer be edited.");
  }

  let personFields: { personId?: string | null; personName?: string | null; competencyMultiplier?: number } = {};
  if (data.personId !== undefined) {
    if (data.personId === null) {
      personFields = { personId: null, personName: null, competencyMultiplier: 1 };
    } else {
      const person = await resolvePerson(existing.projectId, data.personId);
      personFields = { personId: person.id, personName: person.name, competencyMultiplier: person.competency?.multiplier ?? 1 };
    }
  }

  await prisma.wbsTask.update({
    where: { id: taskId },
    data: {
      ...(data.pctComplete !== undefined ? { pctComplete: data.pctComplete } : {}),
      ...(data.actualHours !== undefined ? { actualHours: data.actualHours } : {}),
      ...personFields,
    },
  });

  await writeAudit({
    actor,
    projectId: existing.projectId,
    action: "update",
    entityType: "WbsTask",
    entityId: taskId,
    summary,
    diff: { before: existing, changes: data },
  });
}

/**
 * Commits a task to a sprint (sprintId null = back to the backlog). See the
 * notes on assignTaskToSprint in delivery-actions.ts: a closed sprint can't
 * lose or gain tasks, a started sprint snapshots a departing task's
 * contribution, and the destination gets a fresh hours baseline.
 */
export async function assignTaskToSprintAs(actor: CurrentUser, taskId: string, sprintId: string | null, via = ""): Promise<void> {
  const task = await prisma.wbsTask.findUniqueOrThrow({ where: { id: taskId }, include: { person: true } });
  if (sprintId === task.sprintId) return; // already exactly here — nothing to do

  async function detachFromCurrentSprint() {
    if (!task.sprintId) return;
    const currentSprint = await prisma.sprint.findUniqueOrThrow({ where: { id: task.sprintId } });
    if (currentSprint.closedAt) {
      throw new UserError(`This task's sprint "${currentSprint.name}" is closed — ask a Super Admin to reopen it before removing tasks.`);
    }
    // Still Draft (never started) — nothing has been planned-value
    // committed yet, so a task leaving now needs no snapshot.
    if (!currentSprint.startedAt) return;
    const departure = liveSprintContribution(task);
    const survivors = parseSprintContributions(currentSprint.departedTaskSnapshot).filter((d) => d.taskId !== taskId);
    await prisma.sprint.update({ where: { id: currentSprint.id }, data: { departedTaskSnapshot: [...survivors, departure] } });
  }

  if (sprintId === null) {
    await detachFromCurrentSprint();
    await prisma.wbsTask.update({ where: { id: taskId }, data: { sprintId: null } });
    await writeAudit({ actor, projectId: task.projectId, action: "update", entityType: "WbsTask", entityId: taskId, summary: `Removed "${task.title}" from its sprint${via}` });
    return;
  }

  const sprint = await prisma.sprint.findUniqueOrThrow({ where: { id: sprintId } });
  if (task.projectId !== sprint.projectId) {
    throw new UserError("This task and sprint belong to different projects.");
  }
  if (sprint.closedAt) {
    throw new UserError("This sprint is closed — new tasks can no longer be committed to it.");
  }

  await detachFromCurrentSprint();

  // Returning to a sprint it previously departed: drop that stale entry, since
  // the task's live row covers it again and keeping both would double-count.
  const destinationDepartures = parseSprintContributions(sprint.departedTaskSnapshot);
  const withoutThisTask = destinationDepartures.filter((d) => d.taskId !== taskId);
  if (withoutThisTask.length !== destinationDepartures.length) {
    await prisma.sprint.update({ where: { id: sprintId }, data: { departedTaskSnapshot: withoutThisTask } });
  }

  await prisma.wbsTask.update({ where: { id: taskId }, data: { sprintId, sprintEntryHours: task.actualHours } });
  await writeAudit({ actor, projectId: task.projectId, action: "update", entityType: "WbsTask", entityId: taskId, summary: `Committed "${task.title}" to sprint "${sprint.name}"${via}` });
}

/** A new Draft sprint (not started, so it commits no planned value yet). */
export async function createSprintAs(actor: CurrentUser, projectId: string, name: string, startDate: Date, endDate: Date, via = ""): Promise<{ id: string }> {
  if (!name.trim()) throw new UserError("A sprint name is required.");
  const created = await prisma.sprint.create({ data: { projectId, name: name.trim(), startDate, endDate }, select: { id: true, name: true } });
  await writeAudit({ actor, projectId, action: "create", entityType: "Sprint", entityId: created.id, summary: `Added sprint "${created.name}"${via}` });
  return { id: created.id };
}

/** Re-dates an open or draft sprint; a closed one is locked. */
export async function updateSprintDatesAs(actor: CurrentUser, id: string, data: { startDate?: Date; endDate?: Date }, via = ""): Promise<void> {
  const existing = await prisma.sprint.findUniqueOrThrow({ where: { id } });
  if (existing.closedAt) {
    throw new UserError("This sprint is closed — ask a Super Admin to reopen it before editing.");
  }
  await prisma.sprint.update({ where: { id }, data });
  await writeAudit({
    actor,
    projectId: existing.projectId,
    action: "update",
    entityType: "Sprint",
    entityId: id,
    summary: `Updated a sprint${via}`,
    diff: { before: existing, changes: data },
  });
}
