// Staffing gives access (next-release plan, step C). Pure — tested in
// staffing-access-core.test.ts; lib/staffing-access.ts applies it.
//
// A Project user whose person is on a project's staffing plan gets a Member
// membership on that project (viaStaffing): Read Full on what a lead needs
// and Write on the checklists their roles own items in (lib/rbac-core.ts
// staffingPermissions). It ends when their last row on the project ends. A
// membership someone gave by hand is never touched; one whose access was
// changed by hand (accessCustomized), or that was made Tech Lead or PM, keeps
// its access.

import type { AccessLevel, ModuleName, PortalLevel, ProjectAccessRole } from "@prisma/client";
import { staffingPermissions } from "@/lib/rbac-core";
import { isRowCurrent } from "@/lib/staffing-core";
import { getsAccessFromStaffing } from "@/lib/user-rules";

export type AccessRow = {
  roleKey: string | null;
  endDate: Date | null;
  /** The account linked to the row's person, if any. */
  user: { id: string; level: PortalLevel; isActive: boolean } | null;
};

export type ExistingMembership = {
  id: string;
  userId: string;
  accessRole: ProjectAccessRole;
  viaStaffing: boolean;
  accessCustomized: boolean;
  permissions: { module: ModuleName; access: AccessLevel }[];
};

export type Permission = { module: ModuleName; access: AccessLevel };

export type AccessPlan = {
  create: { userId: string; permissions: Permission[] }[];
  /** Staffing memberships whose access no longer matches the person's roles. */
  update: { membershipId: string; permissions: Permission[] }[];
  /** Staffing memberships whose person is no longer on the plan (or can't get access from it). */
  remove: string[];
};

function samePermissions(a: Permission[], b: Permission[]): boolean {
  const level = (list: Permission[], m: ModuleName) => list.find((p) => p.module === m)?.access ?? "NONE";
  return a.every((p) => level(b, p.module) === p.access) && b.every((p) => level(a, p.module) === p.access);
}

/**
 * What to change so a project's staffing memberships match its staffing plan.
 * `checklistsByRole` is role key -> the checklist modules holding items that
 * role owns on this project.
 */
export function planStaffingAccess(
  rows: AccessRow[],
  memberships: ExistingMembership[],
  checklistsByRole: Record<string, ModuleName[]>,
  today: Date = new Date()
): AccessPlan {
  // Each eligible account -> the checklist modules its live rows own.
  const wanted = new Map<string, Set<ModuleName>>();
  for (const r of rows) {
    if (!r.user || !r.user.isActive || !getsAccessFromStaffing(r.user.level) || !isRowCurrent(r, today)) continue;
    const modules = wanted.get(r.user.id) ?? new Set<ModuleName>();
    for (const m of r.roleKey ? checklistsByRole[r.roleKey] ?? [] : []) modules.add(m);
    wanted.set(r.user.id, modules);
  }

  const plan: AccessPlan = { create: [], update: [], remove: [] };
  const byUser = new Map(memberships.map((m) => [m.userId, m]));
  for (const [userId, modules] of Array.from(wanted)) {
    const permissions = staffingPermissions(Array.from(modules));
    const existing = byUser.get(userId);
    if (!existing) plan.create.push({ userId, permissions });
    else if (existing.viaStaffing && existing.accessRole === "MEMBER" && !existing.accessCustomized && !samePermissions(existing.permissions, permissions)) {
      plan.update.push({ membershipId: existing.id, permissions });
    }
  }
  for (const m of memberships) {
    if (m.viaStaffing && !wanted.has(m.userId)) plan.remove.push(m.id);
  }
  return plan;
}
