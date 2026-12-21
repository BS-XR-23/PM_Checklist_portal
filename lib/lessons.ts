import "server-only";
import { prisma } from "@/lib/prisma";
import { isProjectPm, requireUser } from "@/lib/rbac";
import { PROJECT_TYPE_LABELS, isProjectType } from "@/lib/schedule";
import { inFirstWeek } from "@/lib/first-week-core";
import { suggestLessons } from "@/lib/lessons-core";

export const typeLabel = (t: string) => (isProjectType(t) ? PROJECT_TYPE_LABELS[t] : t);

const PROJECT_SELECT = { id: true, name: true, clientId: true, projectType: true, practiceArea: true, technology: true } as const;

export type SuggestedLesson = { id: string; text: string; tags: string[]; projectName: string; why: string };

/** For a new project's PM and Super Admins (the first-week audience and window): lessons from projects like it. */
export async function loadSuggestedLessons(projectId: string): Promise<{ lessons: SuggestedLesson[]; projectType: string | null } | null> {
  if (!(await isProjectPm(await requireUser(), projectId))) return null;
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { ...PROJECT_SELECT, createdAt: true, status: true } });
  if (!project || !inFirstWeek(project)) return null;

  const lessons = await prisma.lesson.findMany({
    where: { projectId: { not: projectId }, project: { deletedAt: null } },
    orderBy: { createdAt: "desc" },
    take: MAX_LESSONS,
    select: { id: true, text: true, tags: true, createdAt: true, project: { select: PROJECT_SELECT } },
  });
  const picked = suggestLessons(project, lessons, 3, typeLabel);
  if (picked.length === 0) return null;
  return {
    projectType: project.projectType,
    lessons: picked.map(({ lesson, why }) => ({ id: lesson.id, text: lesson.text, tags: lesson.tags, projectName: lesson.project.name, why: why.join(", ") })),
  };
}

/** The newest this many are loaded; the library page says so if there are ever more. */
export const MAX_LESSONS = 2000;
