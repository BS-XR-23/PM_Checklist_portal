"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  requireUser,
  requireProjectAccess,
  isProjectPm,
  writeAudit,
  DEFAULT_CLIENT_PERMISSIONS,
  DEFAULT_LIMITED_PERMISSIONS,
  ACCESS_PRESETS,
} from "@/lib/rbac";
import { staffingPermissions } from "@/lib/rbac-core";
import { syncStaffingAccess } from "@/lib/staffing-access";
import type { Role, ModuleName, AccessLevel } from "@prisma/client";
import { membershipRoleAllowed } from "@/lib/user-rules";
import { ROLE_LABELS } from "@/lib/constants";
import { UserError } from "@/lib/user-error";
import { can, canByLevel } from "@/lib/access-core";

const ASSIGNABLE_ROLES: Role[] = ["PM", "TEAM_MEMBER", "CLIENT", "LIMITED"];

/**
 * Who can change one member's per-area access: a Super Admin for any
 * Client, Guest or Team member; the project's own PM for its Team members
 * (the leads and staff on their staffing plan).
 */
async function requireAccessTuner(membershipId: string, projectId: string) {
  const user = await requireUser();
  await requireProjectAccess(projectId);
  const membership = await prisma.projectMembership.findUniqueOrThrow({ where: { id: membershipId } });
  if (membership.projectId !== projectId) throw new UserError("Membership does not belong to this project.");
  if (membership.role === "PM") throw new UserError("A PM sees and edits every area; there's nothing to set per area.");
  if (can(user, "projects.assignPeople")) return { user, membership };
  if (membership.role === "TEAM_MEMBER" && (await isProjectPm(user, projectId))) return { user, membership };
  throw new UserError(
    membership.role === "TEAM_MEMBER"
      ? "Only the project's PM or a Super Admin can change a Team member's access."
      : "Only a Super Admin can change a Client's or Guest's access."
  );
}

/** Guests and clients only read (docs/USER_ACCESS_PLAN.md decision 3). */
const GUESTS_ONLY_READ = "Clients and guests only read: choose Read full instead of Write.";

function revalidateTeam(projectId: string) {
  revalidatePath(`/projects/${projectId}/team`);
  revalidatePath(`/projects/${projectId}`, "layout");
}

async function requireTeamAdmin(projectId: string) {
  // Only Admin edits membership; enforced here (not just in the UI).
  const user = await requireUser();
  await requireProjectAccess(projectId); // 404 rather than reveal existence to an outsider
  if (!can(user, "projects.assignPeople")) {
    throw new UserError("Only a Super Admin can manage project team membership.");
  }
  return user;
}

export async function addProjectMember(projectId: string, userId: string, role: Role) {
  const user = await requireTeamAdmin(projectId);

  if (!ASSIGNABLE_ROLES.includes(role)) {
    throw new UserError(`Role must be one of: ${ASSIGNABLE_ROLES.join(", ")}. Super Admin/Admin/Management get scope from their global role, not project assignment.`);
  }

  const targetUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!targetUser) {
    throw new UserError("That portal account no longer exists. Create it first (Admin › Portal accounts).");
  }
  if (!targetUser.isActive) {
    throw new UserError(`${targetUser.email} is archived. Reactivate the account first (Admin › Portal accounts).`);
  }
  const already = await prisma.projectMembership.findUnique({ where: { userId_projectId: { userId: targetUser.id, projectId } }, select: { id: true } });
  if (already) throw new UserError(`${targetUser.name} already has access to this project.`);
  // A project role can't exceed the person's global role (a global Guest
  // can't be a project PM) — Super Admin/Admin/Management already see every
  // project and never take a membership.
  if (!membershipRoleAllowed(targetUser.role, role)) {
    throw new UserError(
      canByLevel(targetUser, "projects.viewAll")
        ? `${targetUser.email} is ${ROLE_LABELS[targetUser.role]} and already sees every project.`
        : `${targetUser.email} is a ${ROLE_LABELS[targetUser.role]} globally, so they can't be ${ROLE_LABELS[role]} on a project. Change their role on Portal accounts first.`
    );
  }

  const membership = await prisma.projectMembership.create({
    data: { userId: targetUser.id, projectId, role },
  });

  // A new CLIENT gets the locked-down default permission set immediately
  // (secure-by-default); a new LIMITED/Guest gets the wider READ_LIMITED
  // baseline (DEFAULT_LIMITED_PERMISSIONS); a Team member added by hand gets
  // the staffing plan's read-only set — all starting points only, freely
  // narrowed or widened afterward on this Team tab.
  const defaultPermissions =
    role === "CLIENT" ? DEFAULT_CLIENT_PERMISSIONS : role === "LIMITED" ? DEFAULT_LIMITED_PERMISSIONS : role === "TEAM_MEMBER" ? staffingPermissions([]) : null;
  if (defaultPermissions) {
    await prisma.modulePermission.createMany({
      data: defaultPermissions.map((p) => ({ membershipId: membership.id, module: p.module, access: p.access })),
    });
  }

  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "ProjectMembership",
    entityId: membership.id,
    summary: `Added ${targetUser.email} to the project as ${role}`,
  });

  revalidatePath(`/projects/${projectId}/team`);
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
    summary: `Removed ${existing.user.email} (${existing.role}) from the project`,
  });

  revalidatePath(`/projects/${projectId}/team`);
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
    summary: `Applied "${preset.label}" access preset to a ${membership.role} member`,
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
    summary: `Set ${module} access to ${access} for a ${membership.role} member`,
  });

  revalidateTeam(projectId);
}

/** Puts a staffing-plan member back on the access their roles give (undoes changes made by hand). */
export async function resetStaffingAccess(membershipId: string, projectId: string) {
  const { user, membership } = await requireAccessTuner(membershipId, projectId);
  if (!membership.viaStaffing) throw new UserError("Only access from the staffing plan has defaults to go back to.");

  await prisma.projectMembership.update({ where: { id: membershipId }, data: { accessCustomized: false } });
  await syncStaffingAccess(projectId);

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ModulePermission",
    entityId: membershipId,
    summary: "Reset a Team member's access to what their staffing roles give",
  });
  revalidateTeam(projectId);
}

/** Whether a Team member also gets the weekly status report email (PMs always do). */
export async function setStatusReportCopy(membershipId: string, projectId: string, on: boolean) {
  const { user, membership } = await requireAccessTuner(membershipId, projectId);
  if (membership.role !== "TEAM_MEMBER") throw new UserError("Only Team members can be sent a copy of the status report.");

  await prisma.projectMembership.update({ where: { id: membershipId }, data: { statusReportCopy: on } });
  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ProjectMembership",
    entityId: membershipId,
    summary: `${on ? "Started" : "Stopped"} sending a Team member the weekly status report`,
  });
  revalidateTeam(projectId);
}
