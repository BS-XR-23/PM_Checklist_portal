"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createProject } from "@/lib/create-project";
import { requireUser, writeAudit } from "@/lib/rbac";
import { removeObjects } from "@/lib/file-storage";
import { prisma } from "@/lib/prisma";
import type { ProjectStatus } from "@prisma/client";
import { parseDateInput } from "@/lib/format";
import { isProjectType, type KeyPeople } from "@/lib/schedule";
import { listProjectRoles } from "@/lib/staffing";
import { microsoftStatus } from "@/lib/integrations/msgraph";
import { createProjectWorkspace } from "@/lib/integrations/ms-workspace";
import { UserError } from "@/lib/user-error";
import { can, canByLevel } from "@/lib/access-core";
import { givePresalesOnFirstPm, presalesGivenNote } from "@/lib/project-pm";

export async function createProjectAction(formData: FormData) {
  const user = await requireUser();
  if (!can(user, "projects.manage")) {
    throw new UserError("Only a Super Admin can create projects.");
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new UserError("Project name is required.");

  const client = String(formData.get("client") ?? "").trim();
  const contractValue = Number(formData.get("contractValue") ?? 0);
  // Optional: assign the PM up front instead of a separate trip to the Team
  // tab. Same rule as addProjectMember: only a Project user can be a project's PM.
  const pmUserId = String(formData.get("pmUserId") ?? "").trim() || null;
  const pm = pmUserId ? await prisma.user.findUnique({ where: { id: pmUserId } }) : null;
  if (pmUserId && (!pm || !canByLevel(pm, "projects.pmCandidate") || !pm.isActive)) {
    throw new UserError("The selected PM isn't an active Project user.");
  }

  // Set-up wizard: dates, project type and key people schedule and assign
  // the checklist at creation (lib/schedule.ts). All optional.
  const startDate = parseDateInput(String(formData.get("startDate") ?? "") || null);
  const endDate = parseDateInput(String(formData.get("endDate") ?? "") || null);
  if (startDate && endDate && endDate < startDate) throw new UserError("The end date is before the start date.");
  const projectTypeRaw = String(formData.get("projectType") ?? "");
  const projectType = isProjectType(projectTypeRaw) ? projectTypeRaw : null;
  // Whoever the wizard put in a role starts on the staffing plan in it.
  const keyPeople: KeyPeople = {};
  for (const role of await listProjectRoles()) {
    const personId = String(formData.get(`key_${role.key}`) ?? "").trim();
    if (personId) keyPeople[role.key] = personId;
  }
  // The PM's own People record is the PM key person unless someone else was picked.
  if (!keyPeople.PM && pm) {
    const pmPerson = await prisma.person.findUnique({ where: { userId: pm.id }, select: { id: true } });
    if (pmPerson) keyPeople.PM = pmPerson.id;
  }
  const chosen = Array.from(new Set(Object.values(keyPeople).filter((id): id is string => !!id)));
  if (chosen.length && (await prisma.person.count({ where: { id: { in: chosen } } })) !== chosen.length) {
    throw new UserError("One of the selected people no longer exists — reload and pick again.");
  }

  const project = await createProject({ name, client, contractValue, startDate, endDate, projectType, keyPeople });

  await writeAudit({
    actor: user,
    projectId: project.id,
    action: "create",
    entityType: "Project",
    entityId: project.id,
    summary: `Created project "${project.name}"`,
  });

  if (pm) {
    const membership = await prisma.projectMembership.create({ data: { userId: pm.id, projectId: project.id, accessRole: "PM", role: "PM" } });
    const presalesGiven = await givePresalesOnFirstPm(prisma, pm.id, membership.id);
    await writeAudit({
      actor: user,
      projectId: project.id,
      action: "create",
      entityType: "ProjectMembership",
      entityId: membership.id,
      summary: `Added ${pm.email} to the project as PM${presalesGivenNote(presalesGiven)}`,
    });
  }

  // Teams channel and SharePoint folder (Phase 4). Never blocks the project:
  // a failure is in the sync log, with Retry, and the PM is alerted.
  if (formData.get("createWorkspace") === "1" && microsoftStatus().teams) {
    await createProjectWorkspace(project.id, user, "project-created").catch((err) => console.error("[projects] workspace set-up failed", err));
  }

  revalidatePath("/projects");
  redirect(`/projects/${project.id}/dashboard`);
}

export async function setProjectStatus(projectId: string, status: ProjectStatus) {
  const user = await requireUser();
  if (!can(user, "projects.manage")) {
    throw new UserError("Only a Super Admin can archive or unarchive a project.");
  }

  const existing = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  await prisma.project.update({ where: { id: projectId }, data: { status } });

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "Project",
    entityId: projectId,
    summary: `${status === "ARCHIVED" ? "Archived" : "Unarchived"} project "${existing.name}"`,
  });

  revalidatePath("/projects");
}

export async function deleteProject(projectId: string) {
  const user = await requireUser();
  if (!can(user, "projects.manage")) {
    throw new UserError("Only a Super Admin can delete a project.");
  }

  const existing = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  await prisma.project.update({ where: { id: projectId }, data: { deletedAt: new Date() } });

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "Project",
    entityId: projectId,
    summary: `Deleted project "${existing.name}"`,
  });

  revalidatePath("/projects");
}

export async function restoreProject(projectId: string) {
  const user = await requireUser();
  if (!can(user, "projects.manage")) {
    throw new UserError("Only a Super Admin can restore a project.");
  }

  const existing = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  await prisma.project.update({ where: { id: projectId }, data: { deletedAt: null } });

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "Project",
    entityId: projectId,
    summary: `Restored project "${existing.name}"`,
  });

  revalidatePath("/projects");
}

export async function permanentlyDeleteProject(projectId: string) {
  const user = await requireUser();
  if (!can(user, "delete.permanent")) {
    throw new UserError("Only a Super Admin can permanently delete a project.");
  }

  const existing = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  // Enforced here, not just hidden in the UI — permanent delete is only ever
  // reachable from the Deleted tab (soft-delete first, trash second), so a
  // direct call bypassing that two-step path must be rejected too.
  if (!existing.deletedAt) {
    throw new UserError("Only a soft-deleted project can be permanently deleted — delete it first.");
  }

  // Its files in Storage go too, once the rows are gone (best effort).
  const where = { projectId, storageKey: { not: null } };
  const stored = await Promise.all([
    prisma.evidenceFile.findMany({ where, select: { storageKey: true } }),
    prisma.statusReport.findMany({ where, select: { storageKey: true } }),
    prisma.closingReport.findMany({ where, select: { storageKey: true } }),
  ]);
  await prisma.project.delete({ where: { id: projectId } });
  await removeObjects(stored.flat().map((f) => f.storageKey));

  // No projectId on this entry — the project (and its cascade-deleted audit
  // rows) is gone, so this record of "it was permanently deleted" would be
  // destroyed along with it if it were scoped to the project. Same
  // project-less pattern the Checklist Template actions already use.
  await writeAudit({
    actor: user,
    action: "delete",
    entityType: "Project",
    entityId: projectId,
    summary: `Permanently deleted project "${existing.name}"`,
  });

  revalidatePath("/projects");
}
