import "server-only";
import { prisma } from "@/lib/prisma";
import { cache, type CurrentUser } from "@/lib/rbac";
import { loadReminders } from "@/lib/notifications";
import { applySnoozes, hasMyWork } from "@/lib/my-work";
import { WEEK_DAYS, buildDayItems, isForToday, myReminders, splitDay, type DayItem, type DayProject, type MyDay, type StepData, type Viewer } from "@/lib/my-day-core";
import { can } from "@/lib/access-core";

// The page and its sidebar badge ask for the same things: read them once per request.
const reminders = cache(loadReminders);

/** The same projects as lib/notifications.ts: a PM's own, every active one for Super Admin and Admin. */
const loadScope = cache(async (user: CurrentUser): Promise<{ me: Viewer; projects: Map<string, DayProject> }> => {
  const [person, rows] = await Promise.all([
    prisma.person.findUnique({ where: { userId: user.id }, select: { id: true } }),
    prisma.project.findMany({
      where: { status: "ACTIVE", deletedAt: null, ...(!can(user, "projects.viewAll") ? { memberships: { some: { userId: user.id, accessRole: "PM" } } } : {}) },
      select: { id: true, name: true, client: true, memberships: { where: { accessRole: "PM" }, orderBy: { createdAt: "asc" }, select: { userId: true, user: { select: { name: true } } } } },
    }),
  ]);
  const projects = rows.map((p): [string, DayProject] => [p.id, { id: p.id, name: p.name, client: p.client, pmName: p.memberships[0]?.user.name ?? null, mine: p.memberships.some((m) => m.userId === user.id) }]);
  return { me: { personId: person?.id ?? null, name: user.name, oversees: can(user, "projects.viewAll") }, projects: new Map(projects) };
});

async function loadSteps(projectIds: string[], today: Date): Promise<StepData> {
  const inScope = { projectId: { in: projectIds } };
  const weekEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + WEEK_DAYS + 1);
  const escalated = { ...inScope, escalatedAt: { not: null } };
  const escalation = { id: true, projectId: true, description: true, status: true, escalatedAt: true, escalatedBy: true, escalationNote: true } as const;
  const [changeRequests, milestones, releases, risks, actions, dependencies] = await Promise.all([
    prisma.changeRequest.findMany({
      where: { ...inScope, status: { not: "Rejected" }, OR: [{ status: "Proposed" }, { clientSignoff: "Pending" }, { wbsUpdated: { not: "Yes" } }] },
      select: { id: true, projectId: true, crCode: true, title: true, status: true, clientSignoff: true, wbsUpdated: true, dateRaised: true },
    }),
    prisma.milestone.findMany({ where: { ...inScope, status: "COMPLETED", payment: { clientSignoff: "Pending" } }, select: { id: true, projectId: true, name: true, status: true, actualDate: true } }),
    // Deployed ones whatever their sign-off: a newer signed build settles an older pending one.
    prisma.release.findMany({
      where: { ...inScope, deploymentStatus: { in: ["Planned", "In Progress", "Deployed"] } },
      select: { id: true, projectId: true, version: true, name: true, type: true, releaseDate: true, deploymentStatus: true, approvalStatus: true, uatSignoffStatus: true, _count: { select: { uatCases: true } } },
    }),
    prisma.riskItem.findMany({ where: escalated, select: escalation }),
    prisma.actionItem.findMany({ where: { ...escalated, status: { not: "Done" } }, select: escalation }),
    prisma.dependencyItem.findMany({ where: { ...inScope, status: { not: "Done" }, expectedDate: { lt: weekEnd } }, select: { id: true, projectId: true, description: true, responsible: true, expectedDate: true } }),
  ]);
  const toEscalation = (kind: "risk" | "action") => ({ escalationNote, escalatedAt, ...e }: (typeof risks)[number]) => ({ ...e, kind, escalatedAt: escalatedAt as Date, note: escalationNote });
  return {
    changeRequests,
    milestones: milestones.map((m) => ({ ...m, clientSignoff: "Pending" })),
    releases: releases.map(({ _count, ...r }) => ({ ...r, uatCases: _count.uatCases })),
    escalations: [...risks.map(toEscalation("risk")), ...actions.map(toEscalation("action"))],
    dependencies: dependencies.map((d) => ({ ...d, expectedDate: d.expectedDate as Date })),
  };
}

/** The My Work page: today, this week, waiting on me, waiting on others, and what's snoozed. */
export async function loadMyDay(user: CurrentUser): Promise<MyDay & { snoozed: (DayItem & { snoozedUntil: Date })[] }> {
  const today = new Date();
  const [{ items, snoozes }, { me, projects }] = await Promise.all([reminders(user), loadScope(user)]);
  const data = await loadSteps(Array.from(projects.keys()), today);
  const { visible, snoozed } = applySnoozes(buildDayItems(items, data, me, projects, today), snoozes, today);
  return { ...splitDay(visible, today), snoozed };
}

/** The All items view: every reminder, whoever owns it. */
export async function loadAllItems(user: CurrentUser) {
  const { items, snoozes } = await reminders(user);
  return applySnoozes(items, snoozes, new Date());
}

/** The sidebar badge: how many items are in Today. Runs on every page, so it skips the steps. */
export async function countToday(user: CurrentUser): Promise<number> {
  if (!hasMyWork(user)) return 0;
  const today = new Date();
  const [{ items, snoozes }, { me, projects }] = await Promise.all([reminders(user), loadScope(user)]);
  return applySnoozes(myReminders(items, me, projects), snoozes, today).visible.filter((i) => isForToday(i, today)).length;
}
