"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, requireProjectAccess, writeAudit } from "@/lib/rbac";
import { canManageEngagementsOnProject } from "@/lib/resourcing-rbac";
import { parseDateInput } from "@/lib/format";
import { addRolesForProjectType, applyOwnershipAfterStaffingChange, loadRoleHolders } from "@/lib/staffing";
import { PROJECT_TYPE_LABELS, isProjectType } from "@/lib/schedule";
import { accessChangeNote, syncStaffingAccess, type AccessChange } from "@/lib/staffing-access";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

/** How many open checklist items moved, and whose portal access began or ended (lib/staffing-access.ts). */
export type StaffingResult = { moved: number; access: AccessChange };

// The staffing plan (ProjectEngagement rows, one role each) also feeds the
// assignee pickers on Delivery's Tasks/Sprints tabs and decides who owns
// checklist items (lib/staffing.ts).
function revalidateTeam(projectId: string) {
  revalidatePath(`/projects/${projectId}`, "layout");
  revalidatePath("/admin/people");
  revalidatePath("/my-engagement");
  revalidatePath("/my-projects");
  revalidatePath("/portfolio");
  revalidatePath("/projects");
}

async function requireStaffingWrite(projectId: string) {
  const user = await requireUser();
  await requireProjectAccess(projectId); // 404 rather than reveal existence to an outsider
  if (!canManageEngagementsOnProject(user)) {
    throw new UserError("Only the project's PM or a Super Admin can change its staffing plan.");
  }
  if (can(user, "projects.lead")) {
    const membership = await prisma.projectMembership.findUnique({ where: { userId_projectId: { userId: user.id, projectId } } });
    if (!membership || membership.accessRole !== "PM") {
      throw new UserError("Only the project's PM or a Super Admin can change its staffing plan.");
    }
  }
  return user;
}

async function loadRow(rowId: string, projectId: string) {
  const row = await prisma.projectEngagement.findUniqueOrThrow({
    where: { id: rowId },
    include: { person: { select: { name: true } }, role: { select: { name: true } } },
  });
  if (row.projectId !== projectId) throw new UserError("That row isn't on this project's staffing plan.");
  return row;
}

function checkDates(start: Date | null, end: Date | null) {
  if (start && end && end < start) throw new UserError("The end date is before the start date.");
}

const movedNote = (n: number) => (n ? `; ${n} open checklist item${n === 1 ? "" : "s"} moved to the role's owner` : "");
const rowLabel = (role: string | null | undefined, text: string, person: string | null | undefined) => `${role ?? text}${person ? ` (${person})` : " (not filled)"}`;

/** Adds a role to the plan, filled by a person or left as a gap. */
export async function addStaffingRow(
  projectId: string,
  input: { roleId: string; personId: string | null; startDate: string | null; endDate: string | null }
): Promise<StaffingResult> {
  const user = await requireStaffingWrite(projectId);
  const role = await prisma.projectRole.findUnique({ where: { id: input.roleId } });
  if (!role || !role.isActive) throw new UserError("Pick a role from the list.");
  const person = input.personId ? await prisma.person.findUnique({ where: { id: input.personId }, select: { id: true, name: true } }) : null;
  if (input.personId && !person) throw new UserError("That person is no longer in People. Reload and pick again.");
  if (person) {
    const dup = await prisma.projectEngagement.findFirst({ where: { projectId, roleId: role.id, personId: person.id }, select: { id: true } });
    if (dup) throw new UserError(`${person.name} is already ${role.name} on this project. Change their dates in the list instead.`);
  }
  const startDate = parseDateInput(input.startDate);
  const endDate = parseDateInput(input.endDate);
  checkDates(startDate, endDate);

  const before = await loadRoleHolders(projectId);
  // Filling a role that's on the plan as a gap fills that gap rather than adding a second row.
  const gap = person ? await prisma.projectEngagement.findFirst({ where: { projectId, roleId: role.id, personId: null }, orderBy: { createdAt: "asc" } }) : null;
  const row = gap
    ? await prisma.projectEngagement.update({ where: { id: gap.id }, data: { personId: person!.id, startDate, endDate } })
    : await prisma.projectEngagement.create({ data: { projectId, roleId: role.id, roleOnProject: role.name, personId: person?.id ?? null, startDate, endDate } });
  const moved = await applyOwnershipAfterStaffingChange(projectId, before);
  const access = await syncStaffingAccess(projectId);

  await writeAudit({
    actor: user,
    projectId,
    action: gap ? "update" : "create",
    entityType: "ProjectEngagement",
    entityId: row.id,
    summary: `Staffing plan: ${gap ? "filled" : "added"} ${rowLabel(role.name, role.name, person?.name)}${movedNote(moved)}${accessChangeNote(access)}`,
  });
  revalidateTeam(projectId);
  return { moved, access };
}

/** Changes who fills a row, its role, or its dates. */
export async function updateStaffingRow(
  rowId: string,
  projectId: string,
  input: Partial<{ personId: string | null; roleId: string; startDate: string | null; endDate: string | null }>
): Promise<StaffingResult> {
  const user = await requireStaffingWrite(projectId);
  const existing = await loadRow(rowId, projectId);

  let roleName: string | undefined;
  if (input.roleId !== undefined && input.roleId !== existing.roleId) {
    const role = await prisma.projectRole.findUnique({ where: { id: input.roleId } });
    if (!role || !role.isActive) throw new UserError("Pick a role from the list.");
    roleName = role.name;
  }
  let personName: string | null | undefined;
  if (input.personId !== undefined && input.personId !== existing.personId) {
    if (input.personId) {
      const person = await prisma.person.findUnique({ where: { id: input.personId }, select: { name: true } });
      if (!person) throw new UserError("That person is no longer in People. Reload and pick again.");
      personName = person.name;
    } else personName = null;
  }
  const roleId = input.roleId ?? existing.roleId;
  const personId = input.personId !== undefined ? input.personId : existing.personId;
  if (personId && roleId && (roleName !== undefined || personName !== undefined)) {
    const dup = await prisma.projectEngagement.findFirst({ where: { projectId, roleId, personId, id: { not: rowId } }, select: { id: true } });
    if (dup) throw new UserError("That person already fills that role on this project.");
  }
  const startDate = input.startDate !== undefined ? parseDateInput(input.startDate) : existing.startDate;
  const endDate = input.endDate !== undefined ? parseDateInput(input.endDate) : existing.endDate;
  checkDates(startDate, endDate);

  const before = await loadRoleHolders(projectId);
  await prisma.projectEngagement.update({
    where: { id: rowId },
    data: {
      ...(roleName !== undefined ? { roleId, roleOnProject: roleName } : {}),
      ...(personName !== undefined ? { personId } : {}),
      ...(input.startDate !== undefined ? { startDate } : {}),
      ...(input.endDate !== undefined ? { endDate } : {}),
    },
  });
  const moved = await applyOwnershipAfterStaffingChange(projectId, before);
  const access = await syncStaffingAccess(projectId);

  const what =
    personName !== undefined
      ? personName
        ? `${personName} now fills ${roleName ?? existing.role?.name ?? existing.roleOnProject}`
        : `${existing.person?.name ?? "Nobody"} no longer fills ${roleName ?? existing.role?.name ?? existing.roleOnProject}`
      : `Updated ${rowLabel(roleName ?? existing.role?.name, existing.roleOnProject, existing.person?.name)}`;
  await writeAudit({ actor: user, projectId, action: "update", entityType: "ProjectEngagement", entityId: rowId, summary: `Staffing plan: ${what}${movedNote(moved)}${accessChangeNote(access)}` });
  revalidateTeam(projectId);
  return { moved, access };
}

export async function removeStaffingRow(rowId: string, projectId: string): Promise<StaffingResult> {
  const user = await requireStaffingWrite(projectId);
  const existing = await loadRow(rowId, projectId);
  const before = await loadRoleHolders(projectId);
  await prisma.projectEngagement.delete({ where: { id: rowId } });
  const moved = await applyOwnershipAfterStaffingChange(projectId, before);
  const access = await syncStaffingAccess(projectId);
  await writeAudit({
    actor: user,
    projectId,
    action: "delete",
    entityType: "ProjectEngagement",
    entityId: rowId,
    summary: `Staffing plan: removed ${rowLabel(existing.role?.name, existing.roleOnProject, existing.person?.name)}${movedNote(moved)}${accessChangeNote(access)}`,
  });
  revalidateTeam(projectId);
  return { moved, access };
}

/** Adds an empty row for each role this project's type needs that isn't on the plan yet. */
export async function addRolesForTypeAction(projectId: string): Promise<{ added: string[] }> {
  const user = await requireStaffingWrite(projectId);
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { projectType: true } });
  if (!isProjectType(project.projectType)) throw new UserError("Set the project type on Setup first.");
  const added = await addRolesForProjectType(projectId, project.projectType);
  if (added.length) {
    await writeAudit({
      actor: user,
      projectId,
      action: "create",
      entityType: "ProjectEngagement",
      summary: `Staffing plan: added the roles a ${PROJECT_TYPE_LABELS[project.projectType]} project needs (${added.join(", ")})`,
    });
  }
  revalidateTeam(projectId);
  return { added };
}
