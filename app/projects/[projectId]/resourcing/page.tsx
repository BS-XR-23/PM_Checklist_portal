import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser, requireProjectAccess } from "@/lib/rbac";
import { canViewResourcing } from "@/lib/resourcing-rbac";
import { toDateInputValue } from "@/lib/format";
import { isRowCurrent } from "@/lib/staffing-core";
import { listProjectRoles, loadRoleHolders } from "@/lib/staffing";
import { FALLBACK_OWNER_ROLE, PROJECT_TYPE_LABELS, isProjectType } from "@/lib/schedule";
import { SubNav } from "@/components/ui/sub-nav";
import { loadFirstWeek } from "@/lib/first-week";
import { FirstWeekBar } from "@/components/first-week/first-week-bar";
import { StaffingPlan, type StaffingRow } from "./staffing-plan";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

/**
 * The project's staffing plan: the roles it needs and who fills each, from
 * when to when. It decides who owns checklist items (lib/staffing.ts) and is
 * the pool Delivery's task and sprint assignee pickers draw from.
 */
export default async function StaffingPlanPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const projectId = params.projectId;
  const user = await requireUser();
  await requireProjectAccess(projectId);
  if (!canViewResourcing(user)) redirect(`/projects/${projectId}/dashboard`);

  const membership =
    can(user, "projects.lead") ? await prisma.projectMembership.findUnique({ where: { userId_projectId: { userId: user.id, projectId } } }) : null;
  // Same as the Team page: a PM who is only a Team member here doesn't manage it.
  const isPm = can(user, "projects.writeAll") || (can(user, "projects.lead") && membership?.accessRole === "PM");
  const canSeeTeamTab = can(user, "projects.viewTeam") || isPm;
  const subNavOptions = [
    ...(canSeeTeamTab ? [{ href: "/team", label: "Portal access" }] : []),
    { href: "/resourcing", label: "Staffing plan" },
  ];

  const canEdit = isPm;

  const [project, engagements, roles, people, ownedItems, holders, firstWeek] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { projectType: true } }),
    prisma.projectEngagement.findMany({
      where: { projectId },
      include: { person: { select: { id: true, name: true, title: true } }, role: { select: { id: true, key: true, name: true, order: true } } },
      orderBy: { createdAt: "asc" },
    }),
    listProjectRoles({ includeRetired: true }),
    canEdit ? prisma.person.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, title: true } }) : Promise.resolve([]),
    // Open checklist items per owner role — what each role takes care of here.
    prisma.checklistItem.groupBy({
      by: ["ownerRole"],
      where: { projectId, ownerRole: { not: null }, status: { notIn: ["COMPLETED", "NOT_APPLICABLE"] } },
      _count: { _all: true },
    }),
    loadRoleHolders(projectId),
    loadFirstWeek(projectId),
  ]);

  const openItemsByRole = Object.fromEntries(ownedItems.map((g) => [g.ownerRole as string, g._count._all]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const rows: StaffingRow[] = engagements.map((e) => ({
    id: e.id,
    roleId: e.role?.id ?? null,
    roleKey: e.role?.key ?? null,
    roleName: e.role?.name ?? e.roleOnProject,
    roleOrder: e.role?.order ?? Number.MAX_SAFE_INTEGER,
    inRoleList: !!e.role,
    personId: e.person?.id ?? null,
    personName: e.person?.name ?? null,
    personTitle: e.person?.title ?? null,
    startDate: toDateInputValue(e.startDate),
    endDate: toDateInputValue(e.endDate),
    status: !e.person ? "gap" : !isRowCurrent(e, today) ? "ended" : e.startDate && e.startDate > now ? "upcoming" : "current",
  }));

  const pmName = engagements.find((e) => e.personId && e.personId === holders[FALLBACK_OWNER_ROLE])?.person?.name ?? null;
  const projectType = isProjectType(project.projectType) ? project.projectType : null;
  const onPlan = new Set(engagements.map((e) => e.roleId).filter(Boolean));
  const missingTypeRoles = projectType ? roles.filter((r) => r.isActive && r.projectTypes.includes(projectType) && !onPlan.has(r.id)).map((r) => r.name) : [];

  return (
    <div className="space-y-5">
      <SubNav projectId={projectId} options={subNavOptions} />
      <FirstWeekBar projectId={projectId} firstWeek={firstWeek} current="team" />
      <div>
        <h2 className="text-base font-semibold text-slate-900">Staffing plan</h2>
        <p className="text-sm text-slate-500">
          The roles this project needs and who fills each. Checklist items go to whoever fills their role; a role nobody fills hands its items to
          the Project Manager. Only people on this plan can be picked as assignees on Delivery&apos;s Tasks and Sprints.
        </p>
      </div>
      <StaffingPlan
        projectId={projectId}
        rows={rows}
        roles={roles.filter((r) => r.isActive).map((r) => ({ id: r.id, key: r.key, name: r.name }))}
        people={people}
        canEdit={canEdit}
        openItemsByRole={openItemsByRole}
        pmName={pmName}
        typeLabel={projectType ? PROJECT_TYPE_LABELS[projectType] : null}
        missingTypeRoles={missingTypeRoles}
      />
    </div>
  );
}
