"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireProjectAccess, writeAudit } from "@/lib/rbac";
import { reportRights } from "@/lib/report-guard";
import { parseLesson, type LessonInput } from "@/lib/lessons-core";
import { UserError } from "@/lib/user-error";

// Same people as the rest of the closing form: the project's PM and Super Admin.
async function requireLessonWrite(projectId: string) {
  const user = await requireProjectAccess(projectId);
  if (!(await reportRights(user, projectId)).canGenerate) throw new UserError("Only the project's PM or a Super Admin can change its lessons.");
  return user;
}

function refresh(projectId: string) {
  revalidatePath(`/projects/${projectId}/reports`);
  revalidatePath("/lessons");
}

export async function addLesson(projectId: string, input: LessonInput): Promise<void> {
  const user = await requireLessonWrite(projectId);
  const row = await prisma.lesson.create({ data: { projectId, ...parseLesson(input), createdBy: user.name }, select: { id: true } });
  await writeAudit({ actor: user, projectId, action: "create", entityType: "Lesson", entityId: row.id, summary: "Added a lesson learned" });
  refresh(projectId);
}

/** The lesson with its project, so a lesson's id alone never reaches another project's. */
async function ownLesson(projectId: string, lessonId: string) {
  const lesson = await prisma.lesson.findFirst({ where: { id: lessonId, projectId }, select: { id: true, text: true, tags: true, internal: true } });
  if (!lesson) throw new UserError("This lesson was deleted. Reload the page.");
  return lesson;
}

export async function updateLesson(projectId: string, lessonId: string, input: LessonInput): Promise<void> {
  const user = await requireLessonWrite(projectId);
  const before = await ownLesson(projectId, lessonId);
  const changes = parseLesson(input);
  await prisma.lesson.update({ where: { id: lessonId }, data: changes });
  await writeAudit({ actor: user, projectId, action: "update", entityType: "Lesson", entityId: lessonId, summary: "Changed a lesson learned", diff: { before, changes } });
  refresh(projectId);
}

export async function deleteLesson(projectId: string, lessonId: string): Promise<void> {
  const user = await requireLessonWrite(projectId);
  const before = await ownLesson(projectId, lessonId);
  await prisma.lesson.delete({ where: { id: lessonId } });
  await writeAudit({ actor: user, projectId, action: "delete", entityType: "Lesson", entityId: lessonId, summary: "Deleted a lesson learned", diff: { before } });
  refresh(projectId);
}
