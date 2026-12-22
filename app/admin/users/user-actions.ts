"use server";

import { syncStaffingAccessForUser } from "@/lib/staffing-access";
import { staffingPermissions } from "@/lib/rbac-core";
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { rowsFromUpload } from "@/lib/upload-rows";
import { requireUser, writeAudit, DEFAULT_CLIENT_PERMISSIONS, DEFAULT_LIMITED_PERMISSIONS } from "@/lib/rbac";
import { clearLoginPause } from "@/lib/login-limit";
import { normalizeEmail, isValidEmail, membershipRoleAfterGlobalChange } from "@/lib/user-rules";
import { isCurrentlyActive } from "@/lib/overload";
import { ROLE_LABELS } from "@/lib/constants";
import { isSystemActorEmail } from "@/lib/system-actor";
import type { Role } from "@prisma/client";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

const ALL_ROLES: Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER", "CLIENT", "PM", "TEAM_MEMBER", "LIMITED"];

// Accepts either the raw enum name ("PROGRAM_MANAGER", "Program Manager")
// or the current display label ("Management") — a CSV author reasonably
// might type either, and silently defaulting an unrecognized-but-plausible
// value to Guest would be confusing. Raw enum text is spread LAST so it
// always wins a collision — TPM's label is literally "Admin", which would
// otherwise shadow the real ADMIN enum name and silently downgrade anyone
// who typed "Admin" expecting Super Admin.
const ROLE_TEXT_LOOKUP = new Map<string, Role>([
  ...ALL_ROLES.map((r) => [ROLE_LABELS[r].toUpperCase().replace(/[\s-]+/g, "_"), r] as const),
  ...ALL_ROLES.map((r) => [r, r] as const),
]);

// The automation's own account (lib/system-actor.ts) signs automatic changes in
// the audit log. It can't log in, and nobody may edit, reactivate or delete it.
function assertNotSystemUser(email: string) {
  if (isSystemActorEmail(email)) throw new UserError("This is the portal's automatic account and can't be changed.");
}

async function requireAdmin() {
  const user = await requireUser();
  if (!can(user, "users.manage")) throw new UserError("Only a Super Admin can manage users.");
  return user;
}

export async function createUser(email: string, name: string, role: Role): Promise<{ tempPassword: string }> {
  const admin = await requireAdmin();
  if (!ALL_ROLES.includes(role)) throw new UserError(`Unknown role "${role}".`);
  const cleanName = name.trim();
  if (!cleanName) throw new UserError("Name is required.");

  const normalizedEmail = normalizeEmail(email);
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) throw new UserError(`A user with email ${normalizedEmail} already exists.`);

  const tempPassword = randomBytes(9).toString("base64url");
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  const created = await prisma.user.create({ data: { email: normalizedEmail, name: cleanName, passwordHash, role } });

  await writeAudit({ actor: admin, action: "create", entityType: "User", entityId: created.id, summary: `Created user ${normalizedEmail} with role ${role}` });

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
 * People, every row here mints a real login (temp password + role), so this
 * only ever creates — never updates an existing email — and the caller must
 * be shown every generated temp password once, since (like createUser) it's
 * never retrievable again afterward.
 */
export async function importUsersCsv(formData: FormData): Promise<{
  created: { email: string; tempPassword: string }[];
  skippedDuplicateCount: number;
  unmatchedRoleCount: number;
  invalidEmailCount: number;
}> {
  const admin = await requireAdmin();

  const file = formData.get("file");
  if (!(file instanceof Blob)) throw new UserError("No file uploaded.");
  const buffer = await file.arrayBuffer();
  const rows = parseUserImportRows(buffer);
  if (rows.length === 0) throw new UserError("No rows found — check the file has Name and Email columns.");

  const existingUsers = await prisma.user.findMany({ select: { email: true } });
  const existingEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));
  const seenEmailsInBatch = new Set<string>();

  const created: { email: string; tempPassword: string }[] = [];
  let skippedDuplicateCount = 0;
  let unmatchedRoleCount = 0;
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
    seenEmailsInBatch.add(email);

    const matchedRole = ROLE_TEXT_LOOKUP.get(row.role.toUpperCase().replace(/[\s-]+/g, "_"));
    if (row.role && !matchedRole) unmatchedRoleCount++;
    const role: Role = matchedRole ?? "LIMITED";

    const tempPassword = randomBytes(9).toString("base64url");
    const passwordHash = await bcrypt.hash(tempPassword, 10);
    await prisma.user.create({ data: { email, name: row.name, passwordHash, role } });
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
  return { created, skippedDuplicateCount, unmatchedRoleCount, invalidEmailCount };
}

/**
 * A portal account for someone already in People, linked to them in the same
 * step — the People page's "Create account". Same rules as createUser.
 */
export async function createAccountForPerson(personId: string, email: string, role: Role): Promise<{ email: string; tempPassword: string }> {
  const admin = await requireAdmin();
  if (!ALL_ROLES.includes(role)) throw new UserError(`Unknown role "${role}".`);
  const person = await prisma.person.findUniqueOrThrow({ where: { id: personId }, select: { id: true, name: true, userId: true } });
  if (person.userId) throw new UserError(`${person.name} already has a portal account.`);

  const normalizedEmail = normalizeEmail(email);
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
  if (existing) throw new UserError(`A portal account with email ${normalizedEmail} already exists. Link it with Edit instead.`);

  const tempPassword = randomBytes(9).toString("base64url");
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { email: normalizedEmail, name: person.name, passwordHash, role } });
    await tx.person.update({ where: { id: person.id }, data: { userId: user.id } });
    return user;
  });

  await writeAudit({
    actor: admin,
    action: "create",
    entityType: "User",
    entityId: created.id,
    summary: `Created user ${normalizedEmail} with role ${role}, linked to Person "${person.name}"`,
  });
  // A Team member or PM account gets the projects its person is staffed on.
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

export async function resetUserPassword(userId: string): Promise<{ tempPassword: string }> {
  const admin = await requireAdmin();

  const existing = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assertNotSystemUser(existing.email);
  const tempPassword = randomBytes(9).toString("base64url");
  const passwordHash = await bcrypt.hash(tempPassword, 10);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  await clearLoginPause(existing.email);

  await writeAudit({ actor: admin, action: "update", entityType: "User", entityId: userId, summary: `Reset password for ${existing.email}` });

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

async function assertNotLastActiveAdmin(userId: string, nextRole: Role) {
  const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (target.role !== "ADMIN" || nextRole === "ADMIN" || !target.isActive) return;
  const activeAdmins = await prisma.user.count({ where: { role: "ADMIN", isActive: true } });
  if (activeAdmins <= 1) throw new UserError("This is the only active Super Admin — make someone else Super Admin first.");
}

/**
 * Read-only preview for the role-change confirmation: which project
 * memberships will follow the new role down (PM → Guest turns their project
 * PM memberships into Guest with the default Guest access).
 */
export async function getRoleChangeImpact(userId: string, nextRole: Role): Promise<{ projects: { name: string; from: Role; to: Role }[] }> {
  await requireAdmin();
  const memberships = await prisma.projectMembership.findMany({ where: { userId }, include: { project: { select: { name: true } } } });
  const projects = memberships.flatMap((m) => {
    const to = membershipRoleAfterGlobalChange(nextRole, m.role);
    return to ? [{ name: m.project.name, from: m.role, to }] : [];
  });
  return { projects };
}

export async function updateUserRole(userId: string, role: Role) {
  const admin = await requireAdmin();
  if (!ALL_ROLES.includes(role)) throw new UserError(`Unknown role "${role}".`);
  if (userId === admin.id) throw new UserError("You can't change your own role.");
  await assertNotLastActiveAdmin(userId, role);

  const existing = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assertNotSystemUser(existing.email);
  const memberships = await prisma.projectMembership.findMany({ where: { userId }, include: { project: { select: { name: true } } } });
  // Memberships follow the global role down, so a demoted PM can't keep
  // editing their projects through a membership that still says PM. Each
  // changed membership restarts from the new role's default access.
  const following = memberships.flatMap((m) => {
    const to = membershipRoleAfterGlobalChange(role, m.role);
    return to ? [{ membership: m, to }] : [];
  });
  const defaultsFor = (r: Role) =>
    r === "CLIENT" ? DEFAULT_CLIENT_PERMISSIONS : r === "LIMITED" ? DEFAULT_LIMITED_PERMISSIONS : r === "TEAM_MEMBER" ? staffingPermissions([]) : [];

  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { role } }),
    ...following.flatMap(({ membership, to }) => [
      prisma.modulePermission.deleteMany({ where: { membershipId: membership.id } }),
      prisma.projectMembership.update({ where: { id: membership.id }, data: { role: to } }),
      prisma.modulePermission.createMany({ data: defaultsFor(to).map((p) => ({ membershipId: membership.id, module: p.module, access: p.access })) }),
    ]),
  ]);

  await writeAudit({
    actor: admin,
    action: "role_change",
    entityType: "User",
    entityId: userId,
    summary:
      `Changed ${existing.email}'s role from ${existing.role} to ${role}` +
      (following.length ? `; project role also changed on ${following.map((f) => f.membership.project.name).join(", ")}` : ""),
  });

  // Team member and PM accounts get access from the staffing plan; others lose it.
  await syncStaffingAccessForUser(userId);
  revalidatePath("/admin/users");
  for (const { membership } of following) revalidatePath(`/projects/${membership.projectId}/team`);
}
