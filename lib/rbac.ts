import "server-only";
import * as React from "react";
import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { Role, ModuleName, AccessLevel, Prisma } from "@prisma/client";
import {
  meetsLevel,
  seesContractMoney,
  computeProjectAccess,
  computeModuleAccess,
  DEFAULT_CLIENT_PERMISSIONS,
  DEFAULT_LIMITED_PERMISSIONS,
  ACCESS_PRESETS,
  ALL_MODULES,
  type MembershipLike,
} from "@/lib/rbac-core";
import { UserError } from "@/lib/user-error";
import { can, LEADS_PROJECTS, type AccessSubject } from "@/lib/access-core";

export {
  meetsLevel,
  seesContractMoney,
  computeProjectAccess,
  computeModuleAccess,
  DEFAULT_CLIENT_PERMISSIONS,
  DEFAULT_LIMITED_PERMISSIONS,
  ACCESS_PRESETS,
  type MembershipLike,
};

// ---------------------------------------------------------------------------
// DB-touching helpers — used by pages and server actions.
// ---------------------------------------------------------------------------

// Next's webpack build aliases "react" to a canary build that has `cache()`
// (App Router request memoization); the plain react@18 package resolved by
// Vitest does not. Fall back to an identity wrapper outside Next's build so
// tests keep working — they don't need the dedup, only the dev/prod server does.
export function cache<T extends (...args: never[]) => unknown>(fn: T): T {
  const reactCache = (React as { cache?: (fn: T) => T }).cache;
  return reactCache ? reactCache(fn) : fn;
}

/**
 * The signed-in person. Access is decided from level, the ticks and
 * leadsProjects (lib/access-core.ts); role is the old global role, kept for
 * one release for the audit log's actorRole.
 */
export type CurrentUser = AccessSubject & { id: string; email: string; name: string; role: Role };


/**
 * Identity comes from the session; role is always re-fetched fresh from the DB
 * rather than trusted from the JWT, so an Admin revoking/changing someone's
 * role takes effect immediately, not "next login."
 */
// Multiple helpers below (requireModuleAccess, getModuleAccess, a page's own
// sibling-module check, the layout's getProjectContext, ...) all resolve the
// same session user and project membership independently. `cache()` scopes
// per request in the App Router, so redundant calls within one render dedupe
// to a single DB round trip instead of each re-querying from scratch — this
// is what actually exhausted the connection pool under real navigation.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await getServerSession(authOptions);
  const sessionUserId = (session?.user as { id?: string } | undefined)?.id;
  if (!sessionUserId) return null;

  const user = await prisma.user.findUnique({
    where: { id: sessionUserId },
    include: { _count: { select: { memberships: { where: LEADS_PROJECTS } } } },
  });
  if (!user) return null;
  // Same "immediate, not next login" philosophy as the role re-fetch below:
  // deactivating someone mid-session should cut their access on their very
  // next request, not wait for their JWT to expire.
  if (!user.isActive) return null;
  // After Reset password nothing opens until they choose a new password: a
  // reset password may be the shared default, so it works for that alone.
  // Pages, actions and API routes all come through here.
  if (user.mustChangePassword) redirect("/change-password");

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    level: user.level,
    presalesAccess: user.presalesAccess,
    viewAllProjects: user.viewAllProjects,
    seesMoney: user.seesMoney,
    leadsProjects: user._count.memberships > 0,
  };
});

/**
 * The signed-in, active user who must choose a new password after a reset,
 * or null. Only for /change-password and its action, which getCurrentUser
 * would send straight back to /change-password.
 */
export async function getPasswordChangeUser(): Promise<{ id: string; email: string; name: string; role: Role; passwordHash: string } | null> {
  const session = await getServerSession(authOptions);
  const sessionUserId = (session?.user as { id?: string } | undefined)?.id;
  if (!sessionUserId) return null;
  const user = await prisma.user.findUnique({
    where: { id: sessionUserId },
    select: { id: true, email: true, name: true, role: true, passwordHash: true, isActive: true, mustChangePassword: true },
  });
  if (!user?.isActive || !user.mustChangePassword) return null;
  return { id: user.id, email: user.email, name: user.name, role: user.role, passwordHash: user.passwordHash };
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

const getMembership = cache(async (userId: string, projectId: string): Promise<MembershipLike> => {
  const membership = await prisma.projectMembership.findUnique({
    where: { userId_projectId: { userId, projectId } },
    include: { permissions: true },
  });
  if (!membership) return null;
  // Access from the staffing plan lasts only while one of the person's rows
  // on this project hasn't ended — checked here on every request, so it
  // never outlives the dates even before the daily clean-up removes the row.
  if (membership.viaStaffing) {
    const today = new Date(new Date().setHours(0, 0, 0, 0));
    const live = await prisma.projectEngagement.findFirst({
      where: { projectId, person: { userId }, OR: [{ endDate: null }, { endDate: { gte: today } }] },
      select: { id: true },
    });
    if (!live) return null;
  }
  return { accessRole: membership.accessRole, permissions: membership.permissions };
});

/**
 * Is the current user this project's PM (or a Super Admin)? A global PM can
 * also be on other projects as a Team member through the staffing plan; only
 * a PM membership makes them that project's PM.
 */
export async function isProjectPm(user: CurrentUser, projectId: string): Promise<boolean> {
  if (can(user, "projects.writeAll")) return true;
  if (!can(user, "projects.lead")) return false;
  return (await getMembership(user.id, projectId))?.accessRole === "PM";
}

/**
 * Is the current user one of this project's owners: its PM, or a Tech Lead on
 * it (or a Super Admin)? Owners read its Team and Activity tabs
 * (docs/USER_ACCESS_PLAN.md §5).
 */
export async function isProjectOwner(user: CurrentUser, projectId: string): Promise<boolean> {
  if (await isProjectPm(user, projectId)) return true;
  if (!can(user, "projects.pmCandidate")) return false;
  return (await getMembership(user.id, projectId))?.accessRole === "TECH_LEAD";
}

/** For layouts/pages: 404s (never a "you're not allowed" page — existence isn't revealed) if the user can't enter this project at all. */
export async function requireProjectAccess(projectId: string): Promise<CurrentUser> {
  const user = await requireUser();
  const membership = await getMembership(user.id, projectId);
  if (!computeProjectAccess(user, membership)) notFound();
  return user;
}

/** Effective access level for one module of one project, for the current session user. */
export async function getModuleAccess(projectId: string, module: ModuleName): Promise<AccessLevel> {
  const user = await getCurrentUser();
  if (!user) return "NONE";
  const membership = await getMembership(user.id, projectId);
  return computeModuleAccess(user, membership, module);
}

/** For pages: 404s if access is below minLevel. Returns the actual level so the page can render accordingly. */
export async function requireModuleAccess(projectId: string, module: ModuleName, minLevel: AccessLevel): Promise<AccessLevel> {
  const access = await getModuleAccess(projectId, module);
  if (!meetsLevel(access, minLevel)) notFound();
  return access;
}

/**
 * One-shot: the coarse project gate plus every module's access level, so the
 * project layout can filter nav tabs without a query per tab. 404s if the
 * user can't enter the project at all.
 */
export async function getProjectContext(projectId: string): Promise<{
  user: CurrentUser;
  moduleAccess: Record<ModuleName, AccessLevel>;
}> {
  const user = await requireUser();
  const membership = await getMembership(user.id, projectId);
  if (!computeProjectAccess(user, membership)) notFound();

  const moduleAccess = Object.fromEntries(
    ALL_MODULES.map((m) => [m, computeModuleAccess(user, membership, m)])
  ) as Record<ModuleName, AccessLevel>;

  return { user, moduleAccess };
}

/** For server actions: throws (surfaces as a failed action) instead of 404ing. */
export async function requireModuleWrite(projectId: string, module: ModuleName): Promise<CurrentUser> {
  const user = await requireUser();
  const membership = await getMembership(user.id, projectId);
  const access = computeModuleAccess(user, membership, module);
  if (!meetsLevel(access, "WRITE")) {
    throw new UserError("You don't have permission to change this part of the project. Ask the project's PM.");
  }
  return user;
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

export async function writeAudit(input: {
  actor: CurrentUser;
  projectId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  diff?: Prisma.InputJsonValue;
  isOverride?: boolean;
}) {
  await prisma.auditLog.create({
    data: {
      actorId: input.actor.id,
      actorRole: input.actor.role,
      projectId: input.projectId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      summary: input.summary,
      diff: input.diff,
      isOverride: input.isOverride ?? false,
    },
  });
}

/**
 * The only path that lets a TPM successfully mutate project data. Requires a
 * reason, always logs isOverride:true, and must be wired to a visually
 * distinct "Override" control in the UI — never the same edit affordance a
 * PM uses. Bypasses the normal WRITE gate by design (that's the point), but
 * only reachable from an action that explicitly calls this.
 */
export async function performTpmOverride<T>(input: {
  projectId: string;
  module: ModuleName;
  entityType: string;
  entityId?: string | null;
  reason: string;
  summary: string;
  diff?: Prisma.InputJsonValue;
  mutate: () => Promise<T>;
}): Promise<T> {
  const user = await requireUser();
  if (!can(user, "projects.override")) {
    throw new UserError("Only an Admin or a Super Admin can override a checklist item.");
  }
  if (!input.reason.trim()) {
    throw new UserError("An override reason is required.");
  }

  const result = await input.mutate();

  await writeAudit({
    actor: user,
    projectId: input.projectId,
    action: "override",
    entityType: input.entityType,
    entityId: input.entityId,
    summary: `TPM override: ${input.summary} — reason: ${input.reason.trim()}`,
    diff: input.diff,
    isOverride: true,
  });

  return result;
}
