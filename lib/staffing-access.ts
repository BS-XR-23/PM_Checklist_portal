import "server-only";
import type { ModuleName, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { planStaffingAccess } from "@/lib/staffing-access-core";

// Applies lib/staffing-access-core.ts: keeps each project's staffing
// memberships in step with its staffing plan. Called after every change that
// can affect them (staffing rows, account links, account levels and status)
// and once a day for end dates that passed (the "staffing-access" job).
// lib/rbac.ts also checks the dates on every request, so access never
// outlives a staffing row even if the job hasn't run yet.

type Db = Prisma.TransactionClient | typeof prisma;

export type AccessChange = { given: string[]; ended: string[] };

/** Brings one project's staffing memberships in line with its plan. Returns whose access began and ended. */
export async function syncStaffingAccess(projectId: string, db: Db = prisma, today: Date = new Date()): Promise<AccessChange> {
  const [rows, memberships, items] = await Promise.all([
    db.projectEngagement.findMany({
      where: { projectId, personId: { not: null } },
      select: { endDate: true, role: { select: { key: true } }, person: { select: { user: { select: { id: true, level: true, isActive: true } } } } },
    }),
    db.projectMembership.findMany({
      where: { projectId },
      select: { id: true, userId: true, accessRole: true, viaStaffing: true, accessCustomized: true, permissions: { select: { module: true, access: true } }, user: { select: { name: true } } },
    }),
    db.checklistItem.findMany({ where: { projectId, ownerRole: { not: null } }, distinct: ["ownerRole", "type"], select: { ownerRole: true, type: true } }),
  ]);

  const checklistsByRole: Record<string, ModuleName[]> = {};
  for (const i of items) {
    const checklist = CHECKLIST_TYPE_BY_KEY[i.type as ChecklistType]?.moduleName;
    if (i.ownerRole && checklist) (checklistsByRole[i.ownerRole] ??= []).push(checklist);
  }

  const plan = planStaffingAccess(
    rows.map((r) => ({ roleKey: r.role?.key ?? null, endDate: r.endDate, user: r.person?.user ?? null })),
    memberships,
    checklistsByRole,
    today
  );
  if (plan.create.length === 0 && plan.update.length === 0 && plan.remove.length === 0) return { given: [], ended: [] };

  for (const c of plan.create) {
    await db.projectMembership.create({
      data: { projectId, userId: c.userId, accessRole: "MEMBER", role: "TEAM_MEMBER", viaStaffing: true, permissions: { create: c.permissions } },
    });
  }
  for (const u of plan.update) {
    for (const p of u.permissions) {
      await db.modulePermission.upsert({
        where: { membershipId_module: { membershipId: u.membershipId, module: p.module } },
        create: { membershipId: u.membershipId, module: p.module, access: p.access },
        update: { access: p.access },
      });
    }
  }
  if (plan.remove.length > 0) await db.projectMembership.deleteMany({ where: { id: { in: plan.remove }, viaStaffing: true } });

  const givenIds = new Set(plan.create.map((c) => c.userId));
  const users = givenIds.size ? await db.user.findMany({ where: { id: { in: Array.from(givenIds) } }, select: { name: true } }) : [];
  return {
    given: users.map((u) => u.name),
    ended: memberships.filter((m) => plan.remove.includes(m.id)).map((m) => m.user.name),
  };
}

/** Re-syncs every project this account is staffed on or has staffing access to: after its link, level or status changes. */
export async function syncStaffingAccessForUser(userId: string, db: Db = prisma): Promise<void> {
  const [rows, memberships] = await Promise.all([
    db.projectEngagement.findMany({ where: { person: { userId } }, select: { projectId: true }, distinct: ["projectId"] }),
    db.projectMembership.findMany({ where: { userId, viaStaffing: true }, select: { projectId: true } }),
  ]);
  const projectIds = new Set([...rows.map((r) => r.projectId), ...memberships.map((m) => m.projectId)]);
  for (const projectId of Array.from(projectIds)) await syncStaffingAccess(projectId, db);
}

/** Same, for a People record (before or after its account link changes). */
export async function syncStaffingAccessForPerson(personId: string, db: Db = prisma): Promise<void> {
  const rows = await db.projectEngagement.findMany({ where: { personId }, select: { projectId: true }, distinct: ["projectId"] });
  for (const r of rows) await syncStaffingAccess(r.projectId, db);
}

/** The daily job: every project, so access whose end date passed is removed. */
export async function syncAllStaffingAccess(): Promise<string> {
  const projects = await prisma.project.findMany({ where: { deletedAt: null }, select: { id: true } });
  let given = 0;
  let ended = 0;
  for (const p of projects) {
    const change = await syncStaffingAccess(p.id);
    given += change.given.length;
    ended += change.ended.length;
  }
  return `Checked ${projects.length} project(s): access given to ${given}, ended for ${ended}.`;
}

/** "; gave X and Y access" / "; ended Z's access" for an audit line or a message. */
export function accessChangeNote(change: AccessChange): string {
  const parts: string[] = [];
  if (change.given.length) parts.push(`gave ${change.given.join(", ")} portal access`);
  if (change.ended.length) parts.push(`ended portal access for ${change.ended.join(", ")}`);
  return parts.length ? `; ${parts.join("; ")}` : "";
}
