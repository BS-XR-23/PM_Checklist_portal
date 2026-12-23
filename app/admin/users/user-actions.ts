"use server";

import { syncStaffingAccessForUser } from "@/lib/staffing-access";
import { startingPermissions } from "@/lib/rbac-core";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { rowsFromUpload } from "@/lib/upload-rows";
import { requireUser, writeAudit, type CurrentUser } from "@/lib/rbac";
import { clearLoginPause } from "@/lib/login-limit";
import { resetPasswordFrom } from "@/lib/password-reset-core";
import {
  normalizeEmail,
  isValidEmail,
  ALL_LEVELS,
  accessRoleAfterLevelChange,
  levelsGivableBy,
  mayChangeAccount,
  ticksFor,
  ticksGivableBy,
  ticksAfterLevelChange,
  ticksForNewAccount,
  legacyRoleFor,
  legacyMembershipRole,
  levelFromText,
  type Tick,
} from "@/lib/user-rules";
import { isCurrentlyActive } from "@/lib/overload";
import { ACCESS_ROLE_LABELS, LEVEL_LABELS, TICK_LABELS } from "@/lib/constants";
import { isSystemActorEmail } from "@/lib/system-actor";
import type { PortalLevel, ProjectAccessRole } from "@prisma/client";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

// The automation's own account (lib/system-actor.ts) signs automatic changes in
// the audit log. It can't log in, and nobody may edit, reactivate or delete it.
function assertNotSystemUser(email: string) {
  if (isSystemActorEmail(email)) throw new UserError("This is the portal's automatic account and can't be changed.");
}

/** Everything about accounts (deactivate, delete, passwords, names): Super Admin only. */
async function requireAdmin() {
  const user = await requireUser();
  if (!can(user, "users.manage")) throw new UserError("Only a Super Admin can do this to an account.");
  return user;
}

/** Creating accounts and setting levels and ticks: a Super Admin, or an Admin for Project users and Guests (docs/USER_ACCESS_PLAN.md §7). */
async function requireAssigner() {
  const user = await requireUser();
  if (!can(user, "users.assign")) throw new UserError("Only a Super Admin or an Admin can create accounts and set their level.");
  return user;
}

function assertLevelGivable(actor: CurrentUser, level: PortalLevel) {
  if (!ALL_LEVELS.includes(level)) throw new UserError("Pick a level from the list.");
  if (!levelsGivableBy(actor.level).includes(level)) {
    throw new UserError(`Only a Super Admin can make someone ${LEVEL_LABELS[level]}.`);
  }
}

/** The new account's columns for a level: its default ticks and the old role written alongside. */
function accountLevelData(level: PortalLevel, presalesAccess = false) {
  const ticks = ticksForNewAccount(level, presalesAccess);
  return { level, ...ticks, role: legacyRoleFor(level, ticks.presalesAccess, null) };
}

/**
 * The password a new account or a reset starts with: the server's default
 * (DEFAULT_RESET_PASSWORD) or a random one. Either way they choose their own
 * at the next sign-in (mustChangePassword). The default never goes back to
 * the browser: tempPassword is null when it was used.
 */
async function givenPassword(): Promise<{ passwordHash: string; mustChangePassword: true; tempPassword: string | null }> {
  const { password, isDefault } = resetPasswordFrom(process.env.DEFAULT_RESET_PASSWORD);
  return { passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true, tempPassword: isDefault ? null : password };
}

export async function createUser(email: string, name: string, level: PortalLevel): Promise<{ tempPassword: string | null }> {
  const admin = await requireAssigner();
  assertLevelGivable(admin, level);
  const cleanName = name.trim();
  if (!cleanName) throw new UserError("Name is required.");

  const normalizedEmail = normalizeEmail(email);
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) throw new UserError(`A user with email ${normalizedEmail} already exists.`);

  const { tempPassword, ...password } = await givenPassword();
  const created = await prisma.user.create({ data: { email: normalizedEmail, name: cleanName, ...password, ...accountLevelData(level) } });

  await writeAudit({ actor: admin, action: "create", entityType: "User", entityId: created.id, summary: `Created user ${normalizedEmail} as ${LEVEL_LABELS[level]}` });

  revalidatePath("/admin/users");
  return { tempPassword };
}

type ImportUserRow = { name: string; email: string; role: string };

const USER_IMPORT_HEADER_ALIASES: Record<string, keyof ImportUserRow> = {
  name: "name",
  "full name": "name",
  email: "email",
  "email address": "email",
  role: "role",
  "user role": "role",
  level: "role",
  "portal level": "role",
};

function parseUserImportRows(buffer: ArrayBuffer): ImportUserRow[] {
  return rowsFromUpload(buffer)
    .map((rawRow) => {
      const row: Partial<ImportUserRow> = {};
      for (const [key, value] of Object.entries(rawRow)) {
        const field = USER_IMPORT_HEADER_ALIASES[key.trim().toLowerCase()];
        if (field) row[field] = String(value).trim();
      }
      return { name: row.name ?? "", email: row.email ?? "", role: row.role ?? "" };
    })
    .filter((r) => r.name !== "" && r.email !== "");
}

/**
 * CSV/XLSX bulk import, same shape as People's importPeopleCsv. Unlike
 * People, every row here mints a real login (temp password + level), so this
 * only ever creates — never updates an existing email — and the caller must
 * be shown every generated temp password once, since (like createUser) it's
 * never retrievable again afterward.
 */
export async function importUsersCsv(formData: FormData): Promise<{
  /** tempPassword is null when the account got the server's default password. */
  created: { email: string; tempPassword: string | null }[];
  skippedDuplicateCount: number;
  unmatchedRoleCount: number;
  /** Rows at a level this person may not give (an Admin importing an Admin): skipped. */
  levelNotAllowedCount: number;
  invalidEmailCount: number;
}> {
  const admin = await requireAssigner();

  const file = formData.get("file");
  if (!(file instanceof Blob)) throw new UserError("No file uploaded.");
  const buffer = await file.arrayBuffer();
  const rows = parseUserImportRows(buffer);
  if (rows.length === 0) throw new UserError("No rows found — check the file has Name and Email columns.");

  const existingUsers = await prisma.user.findMany({ select: { email: true } });
  const existingEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));
  const seenEmailsInBatch = new Set<string>();

  const created: { email: string; tempPassword: string | null }[] = [];
  let skippedDuplicateCount = 0;
  let unmatchedRoleCount = 0;
  let levelNotAllowedCount = 0;
  let invalidEmailCount = 0;

  for (const row of rows) {
    const email = row.email.trim().toLowerCase();
    if (!isValidEmail(email)) {
      invalidEmailCount++;
      continue;
    }
    if (existingEmails.has(email) || seenEmailsInBatch.has(email)) {
      skippedDuplicateCount++;
      continue;
    }
    // A level's name, or an old role's (a PM gets Presales & clients); anything else is a Guest.
    const matched = row.role ? levelFromText(row.role) : null;
    if (row.role && !matched) unmatchedRoleCount++;
    const { level, presalesAccess } = matched ?? { level: "GUEST" as const, presalesAccess: false };
    if (!levelsGivableBy(admin.level).includes(level)) {
      levelNotAllowedCount++;
      continue;
    }
    seenEmailsInBatch.add(email);

    const { tempPassword, ...password } = await givenPassword();
    await prisma.user.create({ data: { email, name: row.name, ...password, ...accountLevelData(level, presalesAccess) } });
    created.push({ email, tempPassword });
  }

  if (created.length > 0) {
    await writeAudit({
      actor: admin,
      action: "create",
      entityType: "User",
      entityId: "bulk-import",
      summary: `Imported ${created.length} users from a file`,
    });
  }
  revalidatePath("/admin/users");
  return { created, skippedDuplicateCount, unmatchedRoleCount, levelNotAllowedCount, invalidEmailCount };
}

/**
 * A portal account for someone already in People, linked to them in the same
 * step — the People page's "Create account". Same rules as createUser.
 */
export async function createAccountForPerson(personId: string, email: string, level: PortalLevel): Promise<{ email: string; tempPassword: string | null }> {
  const admin = await requireAssigner();
  assertLevelGivable(admin, level);
  const person = await prisma.person.findUniqueOrThrow({ where: { id: personId }, select: { id: true, name: true, userId: true } });
  if (person.userId) throw new UserError(`${person.name} already has a portal account.`);

  const normalizedEmail = normalizeEmail(email);
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
  if (existing) throw new UserError(`A portal account with email ${normalizedEmail} already exists. Link it with Edit instead.`);

  const { tempPassword, ...password } = await givenPassword();
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { email: normalizedEmail, name: person.name, ...password, ...accountLevelData(level) } });
    await tx.person.update({ where: { id: person.id }, data: { userId: user.id } });
    return user;
  });

  await writeAudit({
    actor: admin,
    action: "create",
    entityType: "User",
    entityId: created.id,
    summary: `Created user ${normalizedEmail} as ${LEVEL_LABELS[level]}, linked to Person "${person.name}"`,
  });
  // A Project user gets the projects their person is staffed on.
  await syncStaffingAccessForUser(created.id);
  revalidatePath("/admin/users");
  revalidatePath("/admin/people");
  return { email: normalizedEmail, tempPassword };
}

/**
 * Puts a portal account's owner into People — the Portal accounts page's
 * "Add to People". Links an existing, unlinked People record with the same
 * email rather than making a duplicate.
 */
export async function addUserToPeople(userId: string): Promise<{ personName: string; linkedExisting: boolean }> {
  const admin = await requireAdmin();
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, name: true, email: true, person: { select: { id: true } } } });
  assertNotSystemUser(user.email);
  if (user.person) throw new UserError(`${user.name} is already in People.`);

  const sameEmail = await prisma.person.findFirst({ where: { email: { equals: user.email, mode: "insensitive" } }, select: { id: true, name: true, userId: true } });
  if (sameEmail?.userId) throw new UserError(`${sameEmail.name} in People already uses ${user.email} and is linked to another account.`);

  const person = sameEmail
    ? await prisma.person.update({ where: { id: sameEmail.id }, data: { userId: user.id }, select: { id: true, name: true } })
    : await prisma.person.create({ data: { name: user.name, email: user.email.toLowerCase(), userId: user.id }, select: { id: true, name: true } });

  await writeAudit({
    actor: admin,
    action: sameEmail ? "update" : "create",
    entityType: "Person",
    entityId: person.id,
    summary: sameEmail ? `Linked Person "${person.name}" to ${user.email}` : `Added ${user.email} to People as "${person.name}"`,
  });
  await syncStaffingAccessForUser(user.id);
  revalidatePath("/admin/users");
  revalidatePath("/admin/people");
  return { personName: person.name, linkedExisting: !!sameEmail };
}

/** Returns what went wrong rather than throwing it: production hides the text of thrown errors. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();

  if (newPassword.length < 8) return { ok: false, message: "The new password must be at least 8 characters." };

  const existing = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const valid = await bcrypt.compare(currentPassword, existing.passwordHash);
  if (!valid) return { ok: false, message: "Your current password isn't right." };

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });

  await writeAudit({ actor: user, action: "update", entityType: "User", entityId: user.id, summary: "Changed their own password" });
  return { ok: true, message: "Password changed." };
}

/** Gives the account a password again (givenPassword): the server's default or a random one, changed at the next sign-in. */
export async function resetUserPassword(userId: string): Promise<{ tempPassword: string | null }> {
  const admin = await requireAdmin();

  const existing = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assertNotSystemUser(existing.email);
  const { tempPassword, ...password } = await givenPassword();
  await prisma.user.update({ where: { id: userId }, data: password });
  await clearLoginPause(existing.email);

  await writeAudit({
    actor: admin,
    action: "update",
    entityType: "User",
    entityId: userId,
    summary: `Reset password for ${existing.email} to ${tempPassword === null ? "the default" : "a temporary one"}; they choose a new one at sign-in`,
  });

  revalidatePath("/admin/users");
  return { tempPassword };
}

export async function updateUserProfile(userId: string, data: Partial<{ name: string; email: string }>) {
  const admin = await requireAdmin();
  const existing = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assertNotSystemUser(existing.email);

  if (data.name !== undefined && !data.name.trim()) throw new UserError("Name can't be blank.");
  let email: string | undefined;
  if (data.email !== undefined) {
    email = normalizeEmail(data.email);
    if (email !== existing.email) {
      const collision = await prisma.user.findUnique({ where: { email } });
      if (collision) throw new UserError(`A user with email ${email} already exists.`);
    }
  }

  await prisma.user.update({
    where: { id: userId },
    data: {
      ...(data.name !== undefined ? { name: data.name.trim() } : {}),
      ...(email !== undefined ? { email } : {}),
    },
  });

  await writeAudit({
    actor: admin,
    action: "update",
    entityType: "User",
    entityId: userId,
    summary: `Updated profile for ${existing.email}`,
    diff: { before: { name: existing.name, email: existing.email }, changes: data },
  });

  revalidatePath("/admin/users");
}

export async function setUserActive(userId: string, isActive: boolean) {
  const admin = await requireAdmin();
  if (userId === admin.id) {
    throw new UserError("You can't deactivate your own account.");
  }

  const existing = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assertNotSystemUser(existing.email);
  await prisma.user.update({ where: { id: userId }, data: { isActive } });

  await writeAudit({
    actor: admin,
    action: "update",
    entityType: "User",
    entityId: userId,
    summary: `${isActive ? "Reactivated" : "Deactivated"} ${existing.email}`,
  });
  // Staffing-plan access ends with the account and comes back with it.
  await syncStaffingAccessForUser(userId);

  revalidatePath("/admin/users");
}

/**
 * Read-only preview for the "Deactivate account" confirmation — deactivating
 * only flips isActive (blocks login immediately), it never touches project
 * memberships, staffing engagements, or item ownership. This just surfaces
 * what will be silently left behind so an Admin can go clean it up manually
 * instead of finding out later.
 */
export async function getDeactivationImpact(userId: string): Promise<{
  membershipCount: number;
  personLinked: boolean;
  activeEngagementCount: number;
  openOwnedItemCount: number;
}> {
  await requireAdmin();

  const [membershipCount, person] = await Promise.all([
    prisma.projectMembership.count({ where: { userId } }),
    prisma.person.findUnique({ where: { userId }, include: { engagements: true } }),
  ]);

  if (!person) {
    return { membershipCount, personLinked: false, activeEngagementCount: 0, openOwnedItemCount: 0 };
  }

  const activeEngagementCount = person.engagements.filter((e) => isCurrentlyActive(e)).length;

  const [openChecklistCount, openRiskCount, openActionCount] = await Promise.all([
    prisma.checklistItem.count({ where: { ownerPersonId: person.id, status: { notIn: ["COMPLETED", "NOT_APPLICABLE"] } } }),
    prisma.riskItem.count({ where: { ownerPersonId: person.id, status: { notIn: ["Closed", "Mitigated"] } } }),
    prisma.actionItem.count({ where: { ownerPersonId: person.id, status: "Open" } }),
  ]);

  return {
    membershipCount,
    personLinked: true,
    activeEngagementCount,
    openOwnedItemCount: openChecklistCount + openRiskCount + openActionCount,
  };
}

/**
 * Whether a user can be permanently removed rather than just deactivated.
 * AuditLog.actorId and PresalesProject.createdBy both reference User with no
 * cascade (Restrict) — deliberately, since those are supposed to be a
 * permanent "who did this" record. So a real delete is only offered for an
 * account with neither: a mistake/duplicate signup, not a real contributor.
 * Anyone else stays on Deactivate.
 */
export async function getDeletionEligibility(userId: string): Promise<{
  eligible: boolean;
  auditLogCount: number;
  presalesProjectCount: number;
}> {
  await requireAdmin();

  const [auditLogCount, presalesProjectCount] = await Promise.all([
    prisma.auditLog.count({ where: { actorId: userId } }),
    prisma.presalesProject.count({ where: { createdById: userId } }),
  ]);

  return {
    eligible: auditLogCount === 0 && presalesProjectCount === 0,
    auditLogCount,
    presalesProjectCount,
  };
}

export async function deleteUser(userId: string) {
  const admin = await requireAdmin();
  if (userId === admin.id) {
    throw new UserError("You can't delete your own account.");
  }

  const existing = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assertNotSystemUser(existing.email);

  // Re-check server-side rather than trusting the client's last-seen
  // eligibility result — this is irreversible, unlike deactivate.
  const eligibility = await getDeletionEligibility(userId);
  if (!eligibility.eligible) {
    throw new UserError("This account has activity history and can't be permanently deleted. Deactivate it instead.");
  }

  // Written with the admin as actor before the row is gone — entityId is a
  // plain string column here, not a foreign key, so it stays valid (and
  // meaningful) after the user it names no longer exists.
  await writeAudit({ actor: admin, action: "delete", entityType: "User", entityId: userId, summary: `Deleted user ${existing.email}` });

  await prisma.user.delete({ where: { id: userId } });

  revalidatePath("/admin/users");
}

/** There must always be an active Super Admin (docs/USER_ACCESS_PLAN.md §7). */
async function assertNotLastActiveSuperAdmin(target: { level: PortalLevel; isActive: boolean }, nextLevel: PortalLevel) {
  if (target.level !== "SUPER_ADMIN" || nextLevel === "SUPER_ADMIN" || !target.isActive) return;
  const active = await prisma.user.count({ where: { level: "SUPER_ADMIN", isActive: true } });
  if (active <= 1) throw new UserError("This is the only active Super Admin — make someone else Super Admin first.");
}

/** The account, checked: it exists, isn't the automatic account, and this person may change its level and ticks. */
async function changeableAccount(actor: CurrentUser, userId: string) {
  const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assertNotSystemUser(target.email);
  if (target.id === actor.id) throw new UserError("You can't change your own level or ticks.");
  if (!mayChangeAccount(actor, target)) throw new UserError(`Only a Super Admin can change a ${LEVEL_LABELS[target.level]}'s access.`);
  return target;
}

/**
 * Read-only preview for the level-change confirmation: the project roles
 * that follow the new level down (a Project user moved to Guest becomes a
 * Viewer on each project, starting locked down).
 */
export async function getLevelChangeImpact(userId: string, nextLevel: PortalLevel): Promise<{ projects: { name: string; from: ProjectAccessRole; to: ProjectAccessRole }[] }> {
  const actor = await requireAssigner();
  await changeableAccount(actor, userId);
  const memberships = await prisma.projectMembership.findMany({ where: { userId }, include: { project: { select: { name: true } } } });
  return {
    projects: memberships.flatMap((m) => {
      const to = accessRoleAfterLevelChange(nextLevel, m.accessRole);
      return to ? [{ name: m.project.name, from: m.accessRole, to }] : [];
    }),
  };
}

export async function updateUserLevel(userId: string, level: PortalLevel) {
  const actor = await requireAssigner();
  assertLevelGivable(actor, level);
  const existing = await changeableAccount(actor, userId);
  if (existing.level === level) return;
  await assertNotLastActiveSuperAdmin(existing, level);

  const memberships = await prisma.projectMembership.findMany({ where: { userId }, include: { project: { select: { name: true } } } });
  // Project roles follow the level down, so someone moved to Guest can't keep
  // writing through a membership that still says PM. Each changed membership
  // restarts locked down, as a new Viewer does.
  const following = memberships.flatMap((m) => {
    const to = accessRoleAfterLevelChange(level, m.accessRole);
    return to ? [{ membership: m, to }] : [];
  });
  const ticks = ticksAfterLevelChange(level, { presalesAccess: existing.presalesAccess, viewAllProjects: existing.viewAllProjects, seesMoney: existing.seesMoney });
  const role = legacyRoleFor(level, ticks.presalesAccess, existing.role);

  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { level, ...ticks, role } }),
    ...following.flatMap(({ membership, to }) => [
      prisma.modulePermission.deleteMany({ where: { membershipId: membership.id } }),
      prisma.projectMembership.update({ where: { id: membership.id }, data: { accessRole: to, role: legacyMembershipRole(to, role), accessCustomized: false, statusReportCopy: false } }),
      prisma.modulePermission.createMany({ data: startingPermissions(to).map((p) => ({ membershipId: membership.id, module: p.module, access: p.access })) }),
    ]),
  ]);

  await writeAudit({
    actor,
    action: "role_change",
    entityType: "User",
    entityId: userId,
    summary:
      `Changed ${existing.email}'s level from ${LEVEL_LABELS[existing.level]} to ${LEVEL_LABELS[level]}` +
      (following.length ? `; now ${ACCESS_ROLE_LABELS.VIEWER} on ${following.map((f) => f.membership.project.name).join(", ")}` : ""),
  });

  // Project users get access from the staffing plan; others lose it.
  await syncStaffingAccessForUser(userId);
  revalidatePath("/admin/users");
  for (const { membership } of following) revalidatePath(`/projects/${membership.projectId}/team`);
}

/** Ticks or unticks Presales & clients, View all projects or Sees money (docs/USER_ACCESS_PLAN.md §4). */
export async function setUserTick(userId: string, tick: Tick, on: boolean) {
  const actor = await requireAssigner();
  const existing = await changeableAccount(actor, userId);
  if (!ticksFor(existing.level).includes(tick)) throw new UserError(`A ${LEVEL_LABELS[existing.level]} can't have ${TICK_LABELS[tick]}.`);
  if (!ticksGivableBy(actor.level).includes(tick)) throw new UserError(`Only a Super Admin can give or take away ${TICK_LABELS[tick]}.`);
  if (existing[tick] === on) return;

  const presalesAccess = tick === "presalesAccess" ? on : existing.presalesAccess;
  const data = tick === "presalesAccess" ? { presalesAccess: on } : tick === "viewAllProjects" ? { viewAllProjects: on } : { seesMoney: on };
  await prisma.user.update({ where: { id: userId }, data: { ...data, role: legacyRoleFor(existing.level, presalesAccess, existing.role) } });
  await writeAudit({
    actor,
    action: "role_change",
    entityType: "User",
    entityId: userId,
    summary: `${on ? "Gave" : "Took away"} ${TICK_LABELS[tick]} ${on ? "to" : "from"} ${existing.email}`,
  });
  revalidatePath("/admin/users");
}
