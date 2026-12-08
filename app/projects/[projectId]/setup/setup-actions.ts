"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { parseDateInput } from "@/lib/format";
import { requireModuleWrite, writeAudit, type CurrentUser } from "@/lib/rbac";
import { OWNER_ROLE_LABELS, PROJECT_TYPE_LABELS, isOwnerRole, isProjectType } from "@/lib/schedule";
import {
  applyProjectProfile,
  applyProjectReschedule,
  assignKeyPerson,
  fillProjectSchedule,
  previewProjectReschedule,
  type ReschedulePreview,
} from "@/lib/project-setup";
import { COPY_PARTS, copyFromProject, type CopyPart, type CopyResult } from "@/lib/copy-from-project";

/** Setup is the PM's (or a Super Admin's) — the same people who edit the PM checklist, minus client/guest write grants. */
async function requireSetupWrite(projectId: string): Promise<CurrentUser> {
  const user = await requireModuleWrite(projectId, "PM_CHECKLIST");
  if (user.role !== "ADMIN" && user.role !== "PM") throw new Error("Only the project's PM or a Super Admin can change its setup.");
  return user;
}

function revalidateSetup(projectId: string) {
  for (const path of ["setup", "dashboard", "checklist/pm", "team", "resourcing", "pm-plan", "milestones", "risks", "delivery", "activity"]) {
    revalidatePath(`/projects/${projectId}/${path}`);
  }
  revalidatePath(`/projects/${projectId}/checklist/[type]`, "page");
  revalidatePath("/projects");
}

export type DetailsInput = {
  startDate: string | null;
  endDate: string | null;
  projectType: string | null;
  practiceArea: string;
  technology: string;
};

function parseDetails(input: DetailsInput) {
  const startDate = parseDateInput(input.startDate || null);
  const endDate = parseDateInput(input.endDate || null);
  if (startDate && endDate && endDate < startDate) throw new Error("The end date is before the start date.");
  if (input.projectType && !isProjectType(input.projectType)) throw new Error("Unknown project type.");
  return { startDate, endDate, projectType: input.projectType || null, practiceArea: input.practiceArea.trim() || null, technology: input.technology.trim() || null };
}

/** What moving the dates would do to the checklist, before saving. */
export async function previewDetailsChange(projectId: string, startDate: string | null, endDate: string | null): Promise<ReschedulePreview> {
  await requireSetupWrite(projectId);
  return previewProjectReschedule(projectId, parseDateInput(startDate || null), parseDateInput(endDate || null));
}

export async function saveProjectDetails(projectId: string, input: DetailsInput, moveItems: boolean): Promise<{ moved: number; markedNa: number; restored: number }> {
  const user = await requireSetupWrite(projectId);
  const next = parseDetails(input);
  const before = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: { startDate: true, endDate: true, projectType: true, practiceArea: true, technology: true },
  });

  const moved = moveItems ? await applyProjectReschedule(projectId, { start: before.startDate, end: before.endDate }, { start: next.startDate, end: next.endDate }) : 0;
  await prisma.project.update({ where: { id: projectId }, data: next });
  const profile = before.projectType !== next.projectType ? await applyProjectProfile(projectId, next.projectType) : { markedNa: 0, restored: 0 };

  const parts = [
    moved ? `moved ${moved} not-started item(s)` : null,
    profile.markedNa ? `marked ${profile.markedNa} item(s) N/A for ${PROJECT_TYPE_LABELS[next.projectType as keyof typeof PROJECT_TYPE_LABELS]}` : null,
    profile.restored ? `restored ${profile.restored} item(s) an earlier profile had marked N/A` : null,
  ].filter(Boolean);
  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "Project",
    entityId: projectId,
    summary: `Updated project setup (dates, type)${parts.length ? `; ${parts.join("; ")}` : ""}`,
    diff: { before, changes: next },
  });
  revalidateSetup(projectId);
  return { moved, ...profile };
}

export async function setKeyPersonAction(projectId: string, role: string, personId: string | null): Promise<{ reassigned: number; addedToTeam: boolean }> {
  const user = await requireSetupWrite(projectId);
  if (!isOwnerRole(role)) throw new Error("Unknown role.");
  let personName: string | null = null;
  if (personId) {
    const person = await prisma.person.findUnique({ where: { id: personId }, select: { name: true } });
    if (!person) throw new Error("That person no longer exists — reload and pick again.");
    personName = person.name;
  }
  const result = await assignKeyPerson(projectId, role, personId);
  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ProjectEngagement",
    summary: personName
      ? `Made ${personName} the ${OWNER_ROLE_LABELS[role]}${result.addedToTeam ? " (added to the team)" : ""}; ${result.reassigned} open item(s) assigned to them`
      : `Cleared the ${OWNER_ROLE_LABELS[role]} key person`,
  });
  revalidateSetup(projectId);
  return result;
}

export async function fillScheduleAction(projectId: string): Promise<{ dated: number; assigned: number }> {
  const user = await requireSetupWrite(projectId);
  const result = await fillProjectSchedule(projectId);
  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ChecklistItem",
    summary: `Filled empty checklist dates and owners: ${result.dated} dated, ${result.assigned} assigned`,
  });
  revalidateSetup(projectId);
  return result;
}

export async function copyFromProjectAction(projectId: string, sourceId: string, parts: string[]): Promise<CopyResult[]> {
  const user = await requireSetupWrite(projectId);
  if (sourceId === projectId) throw new Error("Pick a different project to copy from.");
  const chosen = parts.filter((p): p is CopyPart => (COPY_PARTS as readonly string[]).includes(p));
  if (chosen.length === 0) throw new Error("Pick at least one thing to copy.");
  // You can only copy from a project you could open yourself.
  if (user.role !== "ADMIN") {
    const member = await prisma.projectMembership.findFirst({ where: { userId: user.id, projectId: sourceId }, select: { id: true } });
    if (!member) throw new Error("You can only copy from projects you're a member of.");
  }
  const source = await prisma.project.findUnique({ where: { id: sourceId }, select: { name: true, deletedAt: true } });
  if (!source || source.deletedAt) throw new Error("That project no longer exists.");

  const results = await copyFromProject(sourceId, projectId, chosen);
  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "Project",
    entityId: projectId,
    summary: `Copied from "${source.name}": ${results.map((r) => `${r.part} ${r.copied}${r.skipped ? ` (skipped: ${r.skipped})` : ""}`).join(", ")}`,
  });
  revalidateSetup(projectId);
  return results;
}
