"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, requireProjectAccess, isProjectPm, writeAudit, ACCESS_PRESETS } from "@/lib/rbac";
import { startingPermissions, type ViewerStart } from "@/lib/rbac-core";
import { syncStaffingAccess } from "@/lib/staffing-access";
import type { ModuleName, AccessLevel, PortalLevel, ProjectAccessRole } from "@prisma/client";
import { ALL_ACCESS_ROLES, accessRoleAllowed, accessRolesFor, legacyMembershipRole } from "@/lib/user-rules";
import { ACCESS_ROLE_LABELS, LEVEL_LABELS } from "@/lib/constants";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";
import { givePresalesOnFirstPm, presalesGivenNote } from "@/lib/project-pm";

const VIEWER_STARTS: ViewerStart[] = ["standard-client", "read-limited"];

/**
 * Who can change one member's per-area access: a Super Admin or Admin for
 * any Member, Tech Lead or Viewer; the project's own PM for its Members
 * (the leads and staff on their staffing plan).
 */
async function requireAccessTuner(membershipId: string, projectId: string) {
  const user = await requireUser();
  await requireProjectAccess(projectId);
  const membership = await prisma.projectMembership.findUniqueOrThrow({ where: { id: membershipId } });
  if (membership.projectId !== projectId) throw new UserError("Membership does not belong to this project.");
  if (membership.accessRole === "PM") throw new UserError("A PM sees and edits every area; there's nothing to set per area.");
  if (can(user, "projects.assignPeople")) return { user, membership };
  if (membership.accessRole === "MEMBER" && (await isProjectPm(user, projectId))) return { user, membership };
  throw new UserError(
    membership.accessRole === "MEMBER"
      ? "Only the project's PM, an Admin or a Super Admin can change a Member's access."
      : "Only an Admin or a Super Admin can change a Tech Lead's or Viewer's access."
  );
}

/** Guests and clients only read (docs/USER_ACCESS_PLAN.md decision 3). */
const GUESTS_ONLY_READ = "Clients and guests only read: choose Read full instead of Write.";

function revalidateTeam(projectId: string) {
  revalidatePath(`/projects/${projectId}/team`);
  revalidatePath(`/projects/${projectId}`, "layout");
}

async function requireTeamAdmin(projectId: string) {
  // Enforced here, not just in the UI.
  const user = await requireUser();
  await requireProjectAccess(projectId); // 404 rather than reveal existence to an outsider
  if (!can(user, "projects.assignPeople")) {
    throw new UserError("Only an Admin or a Super Admin can change who's on a project.");
  }
  return user;
}

/** Why this account can't take this project role, or null when it can. */
function accessRoleRefusal(target: { email: string; level: PortalLevel }, accessRole: ProjectAccessRole): string | null {
  if (accessRoleAllowed(target.level, accessRole)) return null;
  if (accessRolesFor(target.level).length === 0) return `${target.email} is ${LEVEL_LABELS[target.level]} and already sees every project.`;
  return `${target.email} is a ${LEVEL_LABELS[target.level]}, so they can only be a Viewer here. Change their level on Portal accounts first.`;
}

export async function addProjectMember(projectId: string, userId: string, accessRole: ProjectAccessRole, viewerStart: ViewerStart = "standard-client") {
  const user = await requireTeamAdmin(projectId);
  if (!ALL_ACCESS_ROLES.includes(accessRole)) throw new UserError("Pick a project role from the list.");
  if (!VIEWER_STARTS.includes(viewerStart)) throw new UserError("Pick how a Viewer starts from the list.");

  const targetUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!targetUser) {
    throw new UserError("That portal account no longer exists. Create it first (Admin › Portal accounts).");
  }
  if (!targetUser.isActive) {
    throw new UserError(`${targetUser.email} is archived. Reactivate the account first (Admin › Portal accounts).`);
  }
  const already = await prisma.projectMembership.findUnique({ where: { userId_projectId: { userId: targetUser.id, projectId } }, select: { id: true } });
  if (already) throw new UserError(`${targetUser.name} already has access to this project.`);
  // The level limits the role: a Guest is only ever a Viewer, and Super
  // Admin, Admin and Management already see every project.
  const refusal = accessRoleRefusal(targetUser, accessRole);
  if (refusal) throw new UserError(refusal);

  // Each project role starts from its own areas (a Viewer from the start
  // picked here), all freely changed afterwards on this Team tab.
  const membership = await prisma.projectMembership.create({
    data: {
      userId: targetUser.id,
      projectId,
      accessRole,
      role: legacyMembershipRole(accessRole, targetUser.role),
      permissions: { create: startingPermissions(accessRole, viewerStart).map((p) => ({ module: p.module, access: p.access })) },
    },
  });
  const presalesGiven = accessRole === "PM" && (await givePresalesOnFirstPm(prisma, targetUser.id, membership.id));

  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "ProjectMembership",
    entityId: membership.id,
    summary: `Added ${targetUser.email} to the project as ${ACCESS_ROLE_LABELS[accessRole]}${presalesGivenNote(presalesGiven)}`,
  });

  revalidateTeam(projectId);
}

/**
 * Changes someone's project role. Their areas restart from the new role's
 * defaults (a Member from the staffing plan goes back to what their staffing
 * roles give).
 */
export async function setProjectRole(membershipId: string, projectId: string, accessRole: ProjectAccessRole, viewerStart: ViewerStart = "standard-client") {
  const user = await requireTeamAdmin(projectId);
  if (!ALL_ACCESS_ROLES.includes(accessRole)) throw new UserError("Pick a project role from the list.");
  if (!VIEWER_STARTS.includes(viewerStart)) throw new UserError("Pick how a Viewer starts from the list.");

  const membership = await prisma.projectMembership.findUniqueOrThrow({ where: { id: membershipId }, include: { user: true } });
  if (membership.projectId !== projectId) throw new UserError("Membership does not belong to this project.");
  if (membership.accessRole === accessRole) return;
  const refusal = accessRoleRefusal(membership.user, accessRole);
  if (refusal) throw new UserError(refusal);

  const fromStaffing = membership.viaStaffing && accessRole === "MEMBER";
  await prisma.$transaction([
    prisma.modulePermission.deleteMany({ where: { membershipId } }),
    prisma.projectMembership.update({
      where: { id: membershipId },
      data: {
        accessRole,
        role: legacyMembershipRole(accessRole, membership.user.role),
        accessCustomized: false,
        // Only Members and Tech Leads can be sent the status report; PMs always get it.
        ...(accessRole === "MEMBER" || accessRole === "TECH_LEAD" ? {} : { statusReportCopy: false }),
      },
    }),
    ...(fromStaffing
      ? []
      : [prisma.modulePermission.createMany({ data: startingPermissions(accessRole, viewerStart).map((p) => ({ membershipId, module: p.module, access: p.access })) })]),
  ]);
  if (fromStaffing) await syncStaffingAccess(projectId);
  const presalesGiven = accessRole === "PM" && (await givePresalesOnFirstPm(prisma, membership.userId, membershipId));

  await writeAudit({
    actor: user,
    projectId,
    action: "role_change",
    entityType: "ProjectMembership",
    entityId: membershipId,
    summary: `Changed ${membership.user.email}'s project role from ${ACCESS_ROLE_LABELS[membership.accessRole]} to ${ACCESS_ROLE_LABELS[accessRole]}${presalesGivenNote(presalesGiven)}`,
  });
  revalidateTeam(projectId);
}

export async function removeProjectMember(membershipId: string, projectId: string) {
  const user = await requireTeamAdmin(projectId);

  const existing = await prisma.projectMembership.findUniqueOrThrow({ where: { id: membershipId }, include: { user: true } });
  if (existing.projectId !== projectId) throw new UserError("Membership does not belong to this project.");
  if (existing.viaStaffing) {
    throw new UserError(`${existing.user.name}'s access comes from the staffing plan and ends with their dates there. Change it on Team › Staffing plan.`);
  }

  await prisma.projectMembership.delete({ where: { id: membershipId } });

  await writeAudit({
    actor: user,
    projectId,
    action: "delete",
    entityType: "ProjectMembership",
    entityId: membershipId,
    summary: `Removed ${existing.user.email} (${ACCESS_ROLE_LABELS[existing.accessRole]}) from the project`,
  });

  revalidateTeam(projectId);
}

/** Bulk-sets every module in one preset's list in a single transaction — same upsert as setModulePermission, just looped. */
export async function applyAccessPreset(membershipId: string, projectId: string, presetKey: string) {
  const { user, membership } = await requireAccessTuner(membershipId, projectId);

  const preset = ACCESS_PRESETS.find((p) => p.key === presetKey);
  if (!preset) throw new UserError(`Unknown access preset: ${presetKey}`);
  if (membership.accessRole === "VIEWER" && preset.permissions.some((p) => p.access === "WRITE")) throw new UserError(GUESTS_ONLY_READ);

  await prisma.$transaction([
    ...preset.permissions.map((p) =>
      prisma.modulePermission.upsert({
        where: { membershipId_module: { membershipId, module: p.module } },
        create: { membershipId, module: p.module, access: p.access },
        update: { access: p.access },
      })
    ),
    // Set by hand now: staffing changes no longer reset it.
    ...(membership.viaStaffing ? [prisma.projectMembership.update({ where: { id: membershipId }, data: { accessCustomized: true } })] : []),
  ]);

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ModulePermission",
    entityId: membershipId,
    summary: `Applied "${preset.label}" access preset to a ${ACCESS_ROLE_LABELS[membership.accessRole]}`,
  });

  revalidateTeam(projectId);
}

export async function setModulePermission(membershipId: string, projectId: string, module: ModuleName, access: AccessLevel) {
  const { user, membership } = await requireAccessTuner(membershipId, projectId);
  if (membership.accessRole === "VIEWER" && access === "WRITE") throw new UserError(GUESTS_ONLY_READ);

  await prisma.$transaction([
    prisma.modulePermission.upsert({
      where: { membershipId_module: { membershipId, module } },
      create: { membershipId, module, access },
      update: { access },
    }),
    ...(membership.viaStaffing ? [prisma.projectMembership.update({ where: { id: membershipId }, data: { accessCustomized: true } })] : []),
  ]);

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ModulePermission",
    entityId: membershipId,
    summary: `Set ${module} access to ${access} for a ${ACCESS_ROLE_LABELS[membership.accessRole]}`,
  });

  revalidateTeam(projectId);
}

/** Puts a staffing-plan member back on the access their roles give (undoes changes made by hand). */
export async function resetStaffingAccess(membershipId: string, projectId: string) {
  const { user, membership } = await requireAccessTuner(membershipId, projectId);
  if (!membership.viaStaffing || membership.accessRole !== "MEMBER") throw new UserError("Only a Member from the staffing plan has defaults to go back to.");

  await prisma.projectMembership.update({ where: { id: membershipId }, data: { accessCustomized: false } });
  await syncStaffingAccess(projectId);

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ModulePermission",
    entityId: membershipId,
    summary: "Reset a Member's access to what their staffing roles give",
  });
  revalidateTeam(projectId);
}

/** Whether a Member or Tech Lead also gets the weekly status report email (PMs always do). */
export async function setStatusReportCopy(membershipId: string, projectId: string, on: boolean) {
  const { user, membership } = await requireAccessTuner(membershipId, projectId);
  if (membership.accessRole !== "MEMBER" && membership.accessRole !== "TECH_LEAD") throw new UserError("Only Members and Tech Leads can be sent a copy of the status report.");

  await prisma.projectMembership.update({ where: { id: membershipId }, data: { statusReportCopy: on } });
  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ProjectMembership",
    entityId: membershipId,
    summary: `${on ? "Started" : "Stopped"} sending a ${ACCESS_ROLE_LABELS[membership.accessRole]} the weekly status report`,
  });
  revalidateTeam(projectId);
}
