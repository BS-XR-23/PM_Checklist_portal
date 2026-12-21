import type { Prisma } from "@prisma/client";

/**
 * The projects a PM, Team member, Client or Guest can open: the ones they have
 * a membership on. The query form of getMembership() in lib/rbac.ts, for lists
 * and search. A staffing-plan membership counts only while the person's row
 * there hasn't ended. Super Admin, Admin and Management open every project and
 * don't need this.
 */
export function memberProjectWhere(userId: string, now: Date = new Date()): Prisma.ProjectWhereInput {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return {
    OR: [
      { memberships: { some: { userId, viaStaffing: false } } },
      {
        memberships: { some: { userId, viaStaffing: true } },
        engagements: { some: { person: { userId }, OR: [{ endDate: null }, { endDate: { gte: today } }] } },
      },
    ],
  };
}
