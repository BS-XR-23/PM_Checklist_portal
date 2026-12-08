import "server-only";
import { prisma } from "@/lib/prisma";
import {
  OWNER_ROLE_LABELS,
  fillSchedule,
  keyPeopleFrom,
  profileChanges,
  reassignChanges,
  rescheduleChanges,
  daysBetween,
  type KeyPeople,
  type OwnerRole,
  type ScheduleItem,
} from "@/lib/schedule";

// Applies lib/schedule.ts's pure rules to a project's rows. Updates are
// batched as updateMany per distinct value (a handful of statements, not one
// per item), which matters over the pooled remote connection.

const SCHEDULE_SELECT = {
  id: true,
  status: true,
  isRecurring: true,
  plannedDate: true,
  ownerPersonId: true,
  owner: true,
  dueAnchor: true,
  dueOffsetDays: true,
  ownerRole: true,
} as const;

export async function loadKeyPeople(projectId: string): Promise<KeyPeople> {
  const engagements = await prisma.projectEngagement.findMany({
    where: { projectId, NOT: { keyRoles: { isEmpty: true } } },
    select: { personId: true, keyRoles: true },
    orderBy: { createdAt: "asc" },
  });
  return keyPeopleFrom(engagements);
}

async function loadScheduleItems(projectId: string): Promise<ScheduleItem[]> {
  return prisma.checklistItem.findMany({ where: { projectId }, select: SCHEDULE_SELECT });
}

function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) map.set(key(r), [...(map.get(key(r)) ?? []), r]);
  return map;
}

async function setPlannedDates(changes: { id: string; date: Date }[]) {
  for (const group of Array.from(groupBy(changes, (c) => String(c.date.getTime())).values())) {
    await prisma.checklistItem.updateMany({ where: { id: { in: group.map((c) => c.id) } }, data: { plannedDate: group[0].date } });
  }
}

async function setOwners(changes: { id: string; personId: string }[]) {
  for (const group of Array.from(groupBy(changes, (c) => c.personId).values())) {
    await prisma.checklistItem.updateMany({ where: { id: { in: group.map((c) => c.id) } }, data: { ownerPersonId: group[0].personId } });
  }
}

/** Fills empty planned dates and owners on not-started items. Never overwrites. */
export async function fillProjectSchedule(projectId: string): Promise<{ dated: number; assigned: number }> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { startDate: true, endDate: true } });
  const [items, keyPeople] = await Promise.all([loadScheduleItems(projectId), loadKeyPeople(projectId)]);
  const changes = fillSchedule(items, project.startDate, project.endDate, keyPeople);
  const dates = changes.filter((c) => c.plannedDate).map((c) => ({ id: c.id, date: c.plannedDate as Date }));
  const owners = changes.filter((c) => c.ownerPersonId).map((c) => ({ id: c.id, personId: c.ownerPersonId as string }));
  await setPlannedDates(dates);
  await setOwners(owners);
  return { dated: dates.length, assigned: owners.length };
}

/** How many not-started items are missing a date or owner that Setup could fill. */
export async function scheduleGaps(projectId: string): Promise<{ undated: number; unowned: number }> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { startDate: true, endDate: true } });
  const [items, keyPeople] = await Promise.all([loadScheduleItems(projectId), loadKeyPeople(projectId)]);
  const changes = fillSchedule(items, project.startDate, project.endDate, keyPeople);
  return { undated: changes.filter((c) => c.plannedDate).length, unowned: changes.filter((c) => c.ownerPersonId).length };
}

/** Marks or restores N/A items for the project's type (only untouched items, or ones a profile marked). */
export async function applyProjectProfile(projectId: string, projectType: string | null): Promise<{ markedNa: number; restored: number }> {
  const items = await prisma.checklistItem.findMany({ where: { projectId }, select: { id: true, status: true, notes: true, notApplicableFor: true } });
  const changes = profileChanges(items, projectType);
  for (const group of Array.from(groupBy(changes, (c) => `${c.status}|${c.notes ?? ""}`).values())) {
    await prisma.checklistItem.updateMany({ where: { id: { in: group.map((c) => c.id) } }, data: { status: group[0].status, notes: group[0].notes } });
  }
  return { markedNa: changes.filter((c) => c.status === "NOT_APPLICABLE").length, restored: changes.filter((c) => c.status === "NOT_STARTED").length };
}

export type ReschedulePreview = { count: number; startDelta: number; endDelta: number };

export async function previewProjectReschedule(projectId: string, newStart: Date | null, newEnd: Date | null): Promise<ReschedulePreview> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { startDate: true, endDate: true } });
  const items = await loadScheduleItems(projectId);
  const changes = rescheduleChanges(items, { start: project.startDate, end: project.endDate }, { start: newStart, end: newEnd });
  return {
    count: changes.length,
    startDelta: project.startDate && newStart ? daysBetween(project.startDate, newStart) : 0,
    endDelta: project.endDate && newEnd ? daysBetween(project.endDate, newEnd) : 0,
  };
}

/** Shifts not-started items by how far the dates moved. Call before saving the new dates. */
export async function applyProjectReschedule(projectId: string, oldDates: { start: Date | null; end: Date | null }, newDates: { start: Date | null; end: Date | null }): Promise<number> {
  const items = await loadScheduleItems(projectId);
  const changes = rescheduleChanges(items, oldDates, newDates);
  await setPlannedDates(changes.map((c) => ({ id: c.id, date: c.to })));
  return changes.length;
}

/**
 * Makes someone the project's key person for a role (or clears the role).
 * They're added to the project's Engagement list if they aren't on it, and
 * take over the role's open items that were unassigned or held by the
 * previous key person.
 */
export async function assignKeyPerson(projectId: string, role: OwnerRole, personId: string | null): Promise<{ reassigned: number; addedToTeam: boolean }> {
  const previous = (await loadKeyPeople(projectId))[role] ?? null;
  if (previous === personId) return { reassigned: 0, addedToTeam: false };

  const holders = await prisma.projectEngagement.findMany({ where: { projectId, keyRoles: { has: role } }, select: { id: true, keyRoles: true } });
  for (const h of holders) {
    await prisma.projectEngagement.update({ where: { id: h.id }, data: { keyRoles: h.keyRoles.filter((r) => r !== role) } });
  }

  let addedToTeam = false;
  if (personId) {
    const existing = await prisma.projectEngagement.findFirst({ where: { projectId, personId }, select: { id: true, keyRoles: true } });
    if (existing) {
      await prisma.projectEngagement.update({ where: { id: existing.id }, data: { keyRoles: Array.from(new Set([...existing.keyRoles, role])) } });
    } else {
      await prisma.projectEngagement.create({ data: { projectId, personId, roleOnProject: OWNER_ROLE_LABELS[role], keyRoles: [role] } });
      addedToTeam = true;
    }
  }

  const ids = reassignChanges(await loadScheduleItems(projectId), role, previous, personId);
  if (personId && ids.length) await prisma.checklistItem.updateMany({ where: { id: { in: ids } }, data: { ownerPersonId: personId } });
  return { reassigned: personId ? ids.length : 0, addedToTeam };
}
