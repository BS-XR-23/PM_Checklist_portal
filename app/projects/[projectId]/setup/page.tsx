import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, requireProjectAccess } from "@/lib/rbac";
import { toDateInputValue } from "@/lib/format";
import { OWNER_ROLES } from "@/lib/schedule";
import { loadKeyPeople, scheduleGaps } from "@/lib/project-setup";
import { COPY_PARTS, COPY_PART_LABELS } from "@/lib/copy-from-project";
import { PageGuide } from "@/components/ui/page-guide";
import { SubNav } from "@/components/ui/sub-nav";
import { SetupClient } from "./setup-client";

export const dynamic = "force-dynamic";

export default async function SetupPage({ params }: { params: { projectId: string } }) {
  const projectId = params.projectId;
  const user = await requireProjectAccess(projectId);
  // Only those who can change setup see it — the PM and Super Admin.
  if (user.role !== "ADMIN" && user.role !== "PM") notFound();
  if ((await getModuleAccess(projectId, "PM_CHECKLIST")) !== "WRITE") notFound();

  const [project, people, keyPeople, gaps, sources, counts] = await Promise.all([
    prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { name: true, startDate: true, endDate: true, projectType: true, practiceArea: true, technology: true },
    }),
    prisma.person.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, title: true } }),
    loadKeyPeople(projectId),
    scheduleGaps(projectId),
    prisma.project.findMany({
      where: { id: { not: projectId }, deletedAt: null, ...(user.role === "ADMIN" ? {} : { memberships: { some: { userId: user.id } } }) },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, client: true },
    }),
    prisma.checklistItem.groupBy({ by: ["status"], where: { projectId, isRecurring: false }, _count: true }),
  ]);
  const naCount = counts.find((c) => c.status === "NOT_APPLICABLE")?._count ?? 0;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <SubNav
        projectId={projectId}
        options={[
          { href: "/setup", label: "Project setup" },
          { href: "/setup/integrations", label: "Integrations" },
        ]}
      />
      <PageGuide
        id="project-setup"
        title="How Setup works"
        points={[
          <>Every checklist item has a due rule (for example &quot;21 days after the project start&quot;) and a default owner role, set on Admin → Checklist Template. Setup turns those into real dates and owners for this project.</>,
          <>Nothing a person has set is overwritten: filling only touches empty dates and owners on items nobody has started.</>,
          <>Moving the start or end date offers to move every not-started item by the same number of days.</>,
          <>The project type marks items that don&apos;t apply (for example store certification on a WebXR project) as N/A, with the reason QMS needs.</>,
        ]}
      />
      <SetupClient
        projectId={projectId}
        details={{
          startDate: toDateInputValue(project.startDate),
          endDate: toDateInputValue(project.endDate),
          projectType: project.projectType,
          practiceArea: project.practiceArea ?? "",
          technology: project.technology ?? "",
        }}
        people={people}
        keyPeople={Object.fromEntries(OWNER_ROLES.map((r) => [r, keyPeople[r] ?? null]))}
        gaps={gaps}
        naCount={naCount}
        sources={sources}
        copyParts={COPY_PARTS.map((p) => ({ key: p, label: COPY_PART_LABELS[p] }))}
      />
    </div>
  );
}
