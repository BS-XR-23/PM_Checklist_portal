import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { canViewClientPages } from "@/lib/client-summary";
import { canViewLessons, isLessonTag } from "@/lib/lessons-core";
import { MAX_LESSONS } from "@/lib/lessons";
import { isProjectType } from "@/lib/schedule";
import { LessonsLibrary, type LibraryLesson } from "./lessons-library";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

/** Lessons library (roadmap P5.6): what every project learned, searchable, for the people who run or oversee projects. */
export default async function LessonsPage(props: { searchParams: Promise<{ q?: string; tag?: string; type?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (!canViewLessons(user.role)) redirect("/projects");

  const where = { project: { deletedAt: null } };
  const [lessons, total, own] = await Promise.all([
    prisma.lesson.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: MAX_LESSONS,
      select: { id: true, text: true, tags: true, createdAt: true, projectId: true, project: { select: { name: true, client: true, projectType: true, technology: true } } },
    }),
    prisma.lesson.count({ where }),
    !can(user, "projects.viewAll") ? prisma.projectMembership.findMany({ where: { userId: user.id, role: "PM" }, select: { projectId: true } }) : Promise.resolve([]),
  ]);
  const ownIds = new Set(own.map((m) => m.projectId));
  // Everyone who opens the client pages, PMs included, sees which client a lesson came from.
  const showClient = canViewClientPages(user.role);

  const rows: LibraryLesson[] = lessons.map((l) => ({
    id: l.id,
    text: l.text,
    tags: l.tags,
    date: l.createdAt.toISOString(),
    projectName: l.project.name,
    projectType: l.project.projectType,
    technology: l.project.technology,
    clientName: showClient || ownIds.has(l.projectId) ? l.project.client : null,
    // Where it's written and edited: only for those who can open that project's Reports.
    href: can(user, "projects.viewAll") || ownIds.has(l.projectId) ? `/projects/${l.projectId}/reports#closing` : null,
  }));
  const { q, tag, type } = searchParams;

  return (
    <AppShell user={user}>
      <header className="border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <h1 className="text-xl font-bold text-slate-900">Lessons</h1>
        <p className="text-sm text-slate-500">What every project learned. PMs add their own on the project&apos;s Reports → Closing.</p>
      </header>
      <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
        {total > rows.length && <p className="text-xs text-slate-500">Showing the newest {rows.length.toLocaleString("en-US")} of {total.toLocaleString("en-US")}.</p>}
        <LessonsLibrary
          lessons={rows}
          initial={{ q: typeof q === "string" ? q : "", tag: isLessonTag(tag) || tag === "NONE" ? tag : "", type: isProjectType(type) ? type : "" }}
        />
      </main>
    </AppShell>
  );
}
