"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { parseDateInput } from "@/lib/format";
import { isProjectPm, requireModuleWrite, writeAudit, type CurrentUser } from "@/lib/rbac";
import { PROJECT_TYPE_LABELS, isProjectType } from "@/lib/schedule";
import {
  applyProjectProfile,
  applyProjectReschedule,
  fillProjectSchedule,
  previewProjectReschedule,
  type ReschedulePreview,
} from "@/lib/project-setup";
import { UserError } from "@/lib/user-error";

/** Setup is the PM's (or a Super Admin's) — the same people who edit the PM checklist, minus client/guest write grants. */
async function requireSetupWrite(projectId: string): Promise<CurrentUser> {
  const user = await requireModuleWrite(projectId, "PM_CHECKLIST");
  if (!(await isProjectPm(user, projectId))) throw new UserError("Only the project's PM or a Super Admin can change its setup.");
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
  if (startDate && endDate && endDate < startDate) throw new UserError("The end date is before the start date.");
  if (input.projectType && !isProjectType(input.projectType)) throw new UserError("Unknown project type.");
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
