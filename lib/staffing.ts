import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { KeyPeople } from "@/lib/schedule";
import { ownershipChanges, roleHolders, unfilledRoles } from "@/lib/staffing-core";

// Applies lib/staffing-core.ts's rules to a project's staffing plan
// (ProjectEngagement rows, one role each) and its checklist items.

type Db = Prisma.TransactionClient | typeof prisma;

/** The role list, in the Admin's order. Retired roles only when asked for. */
export function listProjectRoles(opts: { includeRetired?: boolean } = {}) {
  return prisma.projectRole.findMany({
    where: opts.includeRetired ? {} : { isActive: true },
    orderBy: [{ order: "asc" }, { name: "asc" }],
    select: { id: true, key: true, name: true, projectTypes: true, isActive: true, order: true },
  });
}

async function staffingRows(projectId: string, db: Db = prisma) {
  const rows = await db.projectEngagement.findMany({
    where: { projectId },
    select: { personId: true, endDate: true, createdAt: true, role: { select: { key: true } } },
  });
  return rows.map((r) => ({ personId: r.personId, endDate: r.endDate, createdAt: r.createdAt, roleKey: r.role?.key ?? null }));
}

/** Role key -> who fills it on this project now. */
export async function loadRoleHolders(projectId: string, db: Db = prisma): Promise<KeyPeople> {
  return roleHolders(await staffingRows(projectId, db));
}

/** Role keys on this project's plan that nobody fills now. */
export async function loadUnfilledRoleKeys(projectId: string): Promise<string[]> {
  return unfilledRoles(await staffingRows(projectId));
}

/**
 * Call after changing a project's staffing plan, with the role holders from
 * before the change: moves open checklist items to their role's new owner
 * (lib/staffing-core.ts ownershipChanges). Returns how many items moved.
 */
export async function applyOwnershipAfterStaffingChange(projectId: string, before: KeyPeople, db: Db = prisma): Promise<number> {
  const after = await loadRoleHolders(projectId, db);
  const items = await db.checklistItem.findMany({
    where: { projectId },
    select: { id: true, status: true, isRecurring: true, plannedDate: true, ownerPersonId: true, owner: true, dueAnchor: true, dueOffsetDays: true, ownerRole: true },
  });
  let moved = 0;
  for (const change of ownershipChanges(items, before, after)) {
    await db.checklistItem.updateMany({ where: { id: { in: change.ids } }, data: { ownerPersonId: change.personId } });
    moved += change.ids.length;
  }
  return moved;
}

/** Adds an empty row for each active role a project of this type starts with that isn't on the plan yet. Returns the roles added. */
export async function addRolesForProjectType(projectId: string, projectType: string | null, db: Db = prisma): Promise<string[]> {
  if (!projectType) return [];
  const [roles, existing] = await Promise.all([
    db.projectRole.findMany({ where: { isActive: true, projectTypes: { has: projectType } }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    db.projectEngagement.findMany({ where: { projectId, roleId: { not: null } }, select: { roleId: true } }),
  ]);
  const onPlan = new Set(existing.map((e) => e.roleId));
  const missing = roles.filter((r) => !onPlan.has(r.id));
  if (missing.length > 0) {
    await db.projectEngagement.createMany({ data: missing.map((r) => ({ projectId, roleId: r.id, roleOnProject: r.name })) });
  }
  return missing.map((r) => r.name);
}
