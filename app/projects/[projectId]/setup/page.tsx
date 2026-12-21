import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, isProjectPm, requireProjectAccess } from "@/lib/rbac";
import { toDateInputValue } from "@/lib/format";
import { FALLBACK_OWNER_ROLE } from "@/lib/schedule";
import { scheduleGaps } from "@/lib/project-setup";
import { loadRoleHolders } from "@/lib/staffing";
import { PageGuide } from "@/components/ui/page-guide";
import { SubNav } from "@/components/ui/sub-nav";
import { loadFirstWeek } from "@/lib/first-week";
import { FirstWeekBar } from "@/components/first-week/first-week-bar";
import { SetupClient } from "./setup-client";

export const dynamic = "force-dynamic";

export default async function SetupPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const projectId = params.projectId;
  const user = await requireProjectAccess(projectId);
  // Only those who can change setup see it — the PM and Super Admin.
  if (!(await isProjectPm(user, projectId))) notFound();
  if ((await getModuleAccess(projectId, "PM_CHECKLIST")) !== "WRITE") notFound();

  const [project, roles, holders, gaps, counts, ownerCounts, firstWeek] = await Promise.all([
    prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { name: true, startDate: true, endDate: true, projectType: true, practiceArea: true, technology: true },
    }),
    prisma.projectRole.findMany({ select: { key: true, name: true, order: true } }),
    loadRoleHolders(projectId),
    scheduleGaps(projectId),
    prisma.checklistItem.groupBy({ by: ["status"], where: { projectId, isRecurring: false }, _count: true }),
    prisma.checklistItem.groupBy({
      by: ["ownerRole"],
      where: { projectId, ownerRole: { not: null }, status: { notIn: ["COMPLETED", "NOT_APPLICABLE"] } },
      _count: { _all: true },
    }),
    loadFirstWeek(projectId),
  ]);
  const holderIds = Array.from(new Set(Object.values(holders).filter((id): id is string => !!id)));
  const holderNames = new Map(
    (await prisma.person.findMany({ where: { id: { in: holderIds } }, select: { id: true, name: true } })).map((p) => [p.id, p.name])
  );
  const roleByKey = new Map(roles.map((r) => [r.key, r]));
  const owners = ownerCounts
    .map((g) => {
      const key = g.ownerRole as string;
      const holder = holders[key];
      return { roleKey: key, roleName: roleByKey.get(key)?.name ?? key, holderName: holder ? holderNames.get(holder) ?? null : null, openItems: g._count._all, order: roleByKey.get(key)?.order ?? 9999 };
    })
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...o }) => o);
  const pmHolder = holders[FALLBACK_OWNER_ROLE];
  const pmName = pmHolder ? holderNames.get(pmHolder) ?? null : null;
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
      <FirstWeekBar projectId={projectId} firstWeek={firstWeek} current="setup" />
      <PageGuide
        id="project-setup"
        title="How Setup works"
        points={[
          <>Every checklist item has a due rule (for example &quot;21 days after the project start&quot;) and a default owner role, set on Settings → Checklist Template. Setup turns those into real dates and owners for this project.</>,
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
        owners={owners}
        pmName={pmName}
        gaps={gaps}
        naCount={naCount}
      />
    </div>
  );
}
