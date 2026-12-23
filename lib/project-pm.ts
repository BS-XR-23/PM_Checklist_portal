import type { Prisma, PrismaClient } from "@prisma/client";
import { legacyRoleFor } from "@/lib/user-rules";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Someone made PM on a project for the first time gets the "Presales &
 * clients" tick (docs/USER_ACCESS_PLAN.md §4). It's stored as a normal tick,
 * so their account shows it and a Super Admin or Admin can take it away; it
 * isn't given again while they're PM anywhere else. Call after creating or
 * changing `membershipId` to PM. True when the tick was given.
 */
export async function givePresalesOnFirstPm(db: Db, userId: string, membershipId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { level: true, presalesAccess: true, role: true } });
  if (!user || user.presalesAccess || user.level !== "PROJECT_USER") return false;
  const otherPmProjects = await db.projectMembership.count({ where: { userId, accessRole: "PM", id: { not: membershipId } } });
  if (otherPmProjects > 0) return false;
  await db.user.update({ where: { id: userId }, data: { presalesAccess: true, role: legacyRoleFor("PROJECT_USER", true, user.role) } });
  return true;
}

/** The audit note for givePresalesOnFirstPm's answer. */
export const presalesGivenNote = (given: boolean) => (given ? "; given Presales & clients with their first PM project" : "");
