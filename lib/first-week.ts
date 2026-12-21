import "server-only";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { requireUser, isProjectPm } from "@/lib/rbac";
import { FALLBACK_OWNER_ROLE } from "@/lib/schedule";
import { scheduleGaps } from "@/lib/project-setup";
import { isRowCurrent, roleHolders, unfilledRoles } from "@/lib/staffing-core";
import { summarizeMilestones, milestoneDueDate } from "@/lib/milestones";
import { CHARTER_FIELDS, filledCount } from "@/lib/pm-plan-rules";
import { firstWeek, inFirstWeek, type FirstWeek } from "@/lib/first-week-core";

/** Set by "Hide" for this browser only, and only sent for this project's pages. */
export const FIRST_WEEK_COOKIE = "pm_first_week_hidden";

/**
 * A new project's first-week progress, for its PM and Super Admins — the
 * people who can do all four steps. Null for everyone else and for projects
 * past their first weeks, before anything else is loaded.
 */
export async function loadFirstWeek(projectId: string): Promise<{ week: FirstWeek; hidden: boolean } | null> {
  if (!(await isProjectPm(await requireUser(), projectId))) return null;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { createdAt: true, status: true, startDate: true, endDate: true, projectType: true, contractValue: true },
  });
  if (!project || !inFirstWeek(project)) return null;

  const [gaps, engagements, milestones, plan] = await Promise.all([
    scheduleGaps(projectId),
    prisma.projectEngagement.findMany({
      where: { projectId },
      select: { personId: true, endDate: true, createdAt: true, role: { select: { key: true, name: true } } },
    }),
    prisma.milestone.findMany({
      where: { projectId },
      include: { payment: true, ownerPerson: { select: { name: true } } },
    }),
    prisma.pMPlan.findUnique({ where: { projectId }, include: { stakeholders: { select: { personId: true } } } }),
  ]);

  const rows = engagements.map((e) => ({ personId: e.personId, endDate: e.endDate, createdAt: e.createdAt, roleKey: e.role?.key ?? null }));
  const pm = roleHolders(rows)[FALLBACK_OWNER_ROLE] ?? null;
  const roleName = new Map(engagements.flatMap((e) => (e.role ? [[e.role.key, e.role.name] as const] : [])));

  const week = firstWeek({
    startDate: project.startDate,
    endDate: project.endDate,
    projectType: project.projectType,
    undatedItems: gaps.undated,
    pmFilled: !!pm,
    hasTeam: rows.some((r) => r.personId && r.personId !== pm && isRowCurrent(r)),
    unfilledRoles: unfilledRoles(rows)
      .filter((key) => key !== FALLBACK_OWNER_ROLE)
      .map((key) => roleName.get(key) ?? key),
    contractValue: project.contractValue,
    milestones: milestones
      .filter((m) => m.status !== "NOT_APPLICABLE")
      .map((m) => ({ dated: !!milestoneDueDate(m), owned: !!m.ownerPersonId })),
    allocatedPct: summarizeMilestones(
      milestones.map((m) => ({ ...m, ownerName: m.ownerPerson?.name ?? null })),
      project.contractValue
    ).totalAllocatedPct,
    rationaleFilled: filledCount([plan?.rationale]) === 1,
    charterFilled: plan ? filledCount(CHARTER_FIELDS.map((f) => plan[f])) : 0,
    stakeholdersLinked: plan?.stakeholders.filter((s) => s.personId).length ?? 0,
  });
  return { week, hidden: (await cookies()).get(FIRST_WEEK_COOKIE)?.value === "1" };
}
