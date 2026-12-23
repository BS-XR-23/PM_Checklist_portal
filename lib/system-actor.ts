import "server-only";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { SYSTEM_ACTOR_EMAIL, SYSTEM_ACTOR_NAME } from "@/lib/constants";
import type { CurrentUser } from "@/lib/rbac";

let cached: CurrentUser | null = null;

/**
 * The "user" automatic changes (rules, jobs, auto-logs) are recorded against
 * in the Activity log, so they're never mistaken for a person's edit. The
 * account is inactive and has no usable password (the stored hash isn't a
 * bcrypt hash, so no password matches), so it can't sign in.
 */
export async function getSystemActor(): Promise<CurrentUser> {
  if (cached) return cached;
  const user = await prisma.user.upsert({
    where: { email: SYSTEM_ACTOR_EMAIL },
    create: { email: SYSTEM_ACTOR_EMAIL, name: SYSTEM_ACTOR_NAME, role: "LIMITED", isActive: false, passwordHash: `!no-login!${randomBytes(16).toString("hex")}` },
    update: {},
    select: { id: true, email: true, name: true, role: true, level: true, presalesAccess: true, viewAllProjects: true, seesMoney: true },
  });
  cached = { ...user, leadsProjects: false };
  return cached;
}

export function isSystemActorEmail(email: string): boolean {
  return email.toLowerCase() === SYSTEM_ACTOR_EMAIL;
}
