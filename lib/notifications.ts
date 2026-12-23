import "server-only";
import { prisma } from "@/lib/prisma";
import { reminderBand } from "@/lib/calculations";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { PRESALES_STALE_DAYS } from "@/lib/presales-stage";
import { isDependencyOverdue } from "@/lib/dependencies";
import type { CurrentUser } from "@/lib/rbac";
import { applySnoozes, type ReminderSource as ReminderKind } from "@/lib/my-work";
import { can } from "@/lib/access-core";

// Item-level reminders are deliberately scoped to the roles that own or
// directly manage checklist work ("reminders.receive" in lib/access-core.ts).
// Not Management — their Portfolio view is kept at the aggregate level with
// no drill-down into item-level data (see app/portfolio/page.tsx). Not
// clients or guests — an overdue-item list is a PM-facing safety net, not
// something to surface outward.

const DAY_MS = 86400000;

async function visibleActiveProjectIds(user: CurrentUser): Promise<string[]> {
  if (!can(user, "reminders.receive")) return [];
  // Without every project, reminders cover the projects they manage, not ones they're only staffed on as a Team member.
  const where = !can(user, "projects.viewAll") ? { memberships: { some: { userId: user.id, accessRole: "PM" as const } } } : {};
  const projects = await prisma.project.findMany({
    where: { ...where, status: "ACTIVE", deletedAt: null },
    select: { id: true },
  });
  return projects.map((p) => p.id);
}

export type ReminderItem = {
  href: string;
  contextLabel: string; // project name, or the opportunity name for a presales reminder
  groupId: string; // groups reminders for the "grouped by project" view — a real project id, or the presales opportunity's id when there's no project
  projectId?: string; // present for CHECKLIST/ACTION_ITEM/DEPENDENCY only — a presales reminder isn't scoped to a project
  source: ReminderKind;
  entityId: string; // the checklist item / action item / dependency / opportunity it's about — My Work's quick actions use it
  context: string; // stage / owner / client — the subtitle's first segment
  itemText: string;
  plannedDate: Date;
  band: "OVERDUE" | "DUE_SOON";
  // None of the source models (ChecklistItem/ActionItem/PresalesActionItem/
  // PresalesProject) carry a real priority field, so this is derived purely
  // from urgency: how overdue, or how soon, the planned date is.
  priority: "Low" | "Medium" | "High";
  // Whose it is, for the day page (lib/my-day-core.ts). For a dependency, the party it's expected from.
  owner: { personId: string | null; name: string | null };
  /** Presales only: the deal's owner. */
  dealOwnerId?: string | null;
  escalatedBy?: string | null;
};

function reminderPriority(band: "OVERDUE" | "DUE_SOON", plannedDate: Date, today: Date): ReminderItem["priority"] {
  const diffDays = Math.floor((plannedDate.getTime() - today.getTime()) / DAY_MS);
  if (band === "OVERDUE") return diffDays <= -7 ? "High" : "Medium";
  return diffDays <= 2 ? "Medium" : "Low";
}

type ReminderSource = {
  checklistItems: Awaited<ReturnType<typeof fetchChecklistItems>>;
  actionItems: Awaited<ReturnType<typeof fetchActionItems>>;
  dependencies: Awaited<ReturnType<typeof fetchDependencies>>;
  presalesOpportunities: Awaited<ReturnType<typeof fetchPresalesOpportunities>>;
  presalesActionItems: Awaited<ReturnType<typeof fetchPresalesActionItems>>;
  stalePresalesOpportunities: Awaited<ReturnType<typeof fetchStalePresalesOpportunities>>;
};

function fetchChecklistItems(projectIds: string[]) {
  return projectIds.length === 0
    ? Promise.resolve([])
    : prisma.checklistItem.findMany({
        // isRecurring: cadence items (weekly report, monthly retro) have no
        // single due date to be overdue against — see isTrackedChecklistItem.
        where: { projectId: { in: projectIds }, status: { notIn: ["COMPLETED", "NOT_APPLICABLE"] }, isRecurring: false, plannedDate: { not: null } },
        include: { project: { select: { id: true, name: true } }, ownerPerson: { select: { name: true } } },
      });
}

function fetchActionItems(projectIds: string[]) {
  return projectIds.length === 0
    ? Promise.resolve([])
    : prisma.actionItem.findMany({
        where: { projectId: { in: projectIds }, status: { not: "Done" }, dueDate: { not: null } },
        include: { project: { select: { id: true, name: true } }, ownerPerson: { select: { name: true } } },
      });
}

// Only High/Extreme items, and only once they're overdue (filtered in
// buildReminders) — same rule as project health (lib/dependencies.ts).
function fetchDependencies(projectIds: string[]) {
  return projectIds.length === 0
    ? Promise.resolve([])
    : prisma.dependencyItem.findMany({
        where: { projectId: { in: projectIds }, status: { not: "Done" }, priority: { in: ["High", "Extreme"] }, expectedDate: { not: null } },
        include: { project: { select: { id: true, name: true } } },
      });
}

function fetchPresalesOpportunities() {
  // Presales isn't project-scoped (no membership concept — any of these
  // roles already sees every opportunity via app/presales/page.tsx), so no
  // visibleActiveProjectIds-style filtering is needed here.
  return prisma.presalesProject.findMany({
    where: { outcome: "OPEN", deletedAt: null, expectedCloseDate: { not: null } },
    include: { dealOwnerPerson: { select: { name: true } } },
  });
}

function fetchPresalesActionItems() {
  // Once Won, these action items were already copied into the new project's
  // real ActionItem table (winPresalesProject) — reminding about the
  // presales-side rows again would be noise the delivery PM can't act on
  // from there. Once Lost, there's nothing left to chase.
  return prisma.presalesActionItem.findMany({
    where: { status: { not: "Done" }, dueDate: { not: null }, presalesProject: { outcome: "OPEN", deletedAt: null } },
    include: { presalesProject: { select: { id: true, name: true, dealOwnerPersonId: true } }, ownerPerson: { select: { name: true } } },
  });
}

function fetchStalePresalesOpportunities() {
  // Same no-membership-filtering rationale as fetchPresalesOpportunities.
  // onHold: false — a deliberately-paused deal shouldn't trigger a "going
  // cold" alarm the way one that's just been neglected should.
  return prisma.presalesProject.findMany({
    where: { outcome: "OPEN", deletedAt: null, onHold: false },
    select: { id: true, name: true, client: true, updatedAt: true, dealOwnerPersonId: true, dealOwnerPerson: { select: { name: true } } },
  });
}

async function fetchReminderSource(user: CurrentUser): Promise<ReminderSource> {
  if (!can(user, "reminders.receive")) {
    return { checklistItems: [], actionItems: [], dependencies: [], presalesOpportunities: [], presalesActionItems: [], stalePresalesOpportunities: [] };
  }
  const projectIds = await visibleActiveProjectIds(user);
  const [checklistItems, actionItems, dependencies, presalesOpportunities, presalesActionItems, stalePresalesOpportunities] = await Promise.all([
    fetchChecklistItems(projectIds),
    fetchActionItems(projectIds),
    fetchDependencies(projectIds),
    fetchPresalesOpportunities(),
    fetchPresalesActionItems(),
    fetchStalePresalesOpportunities(),
  ]);
  return { checklistItems, actionItems, dependencies, presalesOpportunities, presalesActionItems, stalePresalesOpportunities };
}

function buildReminders(source: ReminderSource, today: Date): ReminderItem[] {
  const checklistReminders = source.checklistItems
    .map((i) => ({ i, band: reminderBand(i.plannedDate, i.status === "COMPLETED" || i.status === "NOT_APPLICABLE", today) }))
    .filter((x): x is { i: (typeof source.checklistItems)[number]; band: "OVERDUE" | "DUE_SOON" } => x.band !== null)
    .map(({ i, band }) => ({
      href: `/projects/${i.project.id}/checklist/${CHECKLIST_TYPE_BY_KEY[i.type as ChecklistType].routeSegment}`,
      contextLabel: i.project.name,
      groupId: i.project.id,
      projectId: i.project.id,
      source: "CHECKLIST" as const,
      entityId: i.id,
      context: i.stage,
      itemText: i.itemText,
      plannedDate: i.plannedDate as Date,
      band,
      priority: reminderPriority(band, i.plannedDate as Date, today),
      owner: { personId: i.ownerPersonId, name: i.ownerPerson?.name ?? i.owner },
    }));

  const actionItemReminders = source.actionItems
    .map((a) => ({ a, band: reminderBand(a.dueDate, a.status === "Done", today) }))
    .filter((x): x is { a: (typeof source.actionItems)[number]; band: "OVERDUE" | "DUE_SOON" } => x.band !== null)
    .map(({ a, band }) => ({
      href: `/projects/${a.project.id}/decisions#action-items`,
      contextLabel: a.project.name,
      groupId: a.project.id,
      projectId: a.project.id,
      source: "ACTION_ITEM" as const,
      entityId: a.id,
      context: a.ownerPerson?.name ?? a.owner ?? "Unassigned",
      itemText: a.description,
      plannedDate: a.dueDate as Date,
      band,
      priority: reminderPriority(band, a.dueDate as Date, today),
      owner: { personId: a.ownerPersonId, name: a.ownerPerson?.name ?? a.owner },
      escalatedBy: a.escalatedAt ? a.escalatedBy : null,
    }));

  const dependencyReminders = source.dependencies
    .filter((d) => isDependencyOverdue(d, today))
    .map((d) => ({
      href: `/projects/${d.project.id}/dependencies`,
      contextLabel: d.project.name,
      groupId: d.project.id,
      projectId: d.project.id,
      source: "DEPENDENCY" as const,
      entityId: d.id,
      context: `Waiting on ${d.responsible?.trim() || "someone outside the team"} · ${d.priority}`,
      itemText: d.description,
      plannedDate: d.expectedDate as Date,
      band: "OVERDUE" as const,
      priority: reminderPriority("OVERDUE", d.expectedDate as Date, today),
      owner: { personId: null, name: d.responsible },
    }));

  const presalesReminders = source.presalesOpportunities
    .map((o) => ({ o, band: reminderBand(o.expectedCloseDate, false, today) }))
    .filter((x): x is { o: (typeof source.presalesOpportunities)[number]; band: "OVERDUE" | "DUE_SOON" } => x.band !== null)
    .map(({ o, band }) => ({
      href: `/presales/${o.id}`,
      contextLabel: o.name,
      groupId: o.id,
      source: "PRESALES_OPPORTUNITY" as const,
      entityId: o.id,
      context: o.client ?? "No client set",
      itemText: "Expected close date",
      plannedDate: o.expectedCloseDate as Date,
      band,
      priority: reminderPriority(band, o.expectedCloseDate as Date, today),
      owner: { personId: o.dealOwnerPersonId, name: o.dealOwnerPerson?.name ?? null },
      dealOwnerId: o.dealOwnerPersonId,
    }));

  const presalesActionItemReminders = source.presalesActionItems
    .map((a) => ({ a, band: reminderBand(a.dueDate, a.status === "Done", today) }))
    .filter((x): x is { a: (typeof source.presalesActionItems)[number]; band: "OVERDUE" | "DUE_SOON" } => x.band !== null)
    .map(({ a, band }) => ({
      href: `/presales/${a.presalesProject.id}`,
      contextLabel: a.presalesProject.name,
      groupId: a.presalesProject.id,
      source: "PRESALES_ACTION_ITEM" as const,
      entityId: a.id,
      context: a.ownerPerson?.name ?? a.owner ?? "Unassigned",
      itemText: a.description,
      plannedDate: a.dueDate as Date,
      band,
      priority: reminderPriority(band, a.dueDate as Date, today),
      owner: { personId: a.ownerPersonId, name: a.ownerPerson?.name ?? a.owner },
      dealOwnerId: a.presalesProject.dealOwnerPersonId,
    }));

  // Reuses reminderBand unmodified by feeding it a synthetic "goes stale at"
  // deadline (updatedAt + PRESALES_STALE_DAYS) instead of writing separate
  // elapsed-since logic — OVERDUE once the deadline has passed (already
  // stale), DUE_SOON within 7 days of going stale (about to go stale).
  const staleReminders = source.stalePresalesOpportunities
    .map((o) => {
      const deadline = new Date(o.updatedAt.getTime() + PRESALES_STALE_DAYS * DAY_MS);
      return { o, deadline, band: reminderBand(deadline, false, today) };
    })
    .filter((x): x is { o: (typeof source.stalePresalesOpportunities)[number]; deadline: Date; band: "OVERDUE" | "DUE_SOON" } => x.band !== null)
    .map(({ o, deadline, band }) => ({
      href: `/presales/${o.id}`,
      contextLabel: o.name,
      groupId: o.id,
      source: "PRESALES_STALE" as const,
      entityId: o.id,
      context: o.client ?? "No client set",
      itemText: "No activity — decisions, action items, or checklist",
      plannedDate: deadline,
      band,
      priority: reminderPriority(band, deadline, today),
      owner: { personId: o.dealOwnerPersonId, name: o.dealOwnerPerson?.name ?? null },
      dealOwnerId: o.dealOwnerPersonId,
    }));

  return [...checklistReminders, ...actionItemReminders, ...dependencyReminders, ...presalesReminders, ...presalesActionItemReminders, ...staleReminders].sort((a, b) => {
    if (a.band !== b.band) return a.band === "OVERDUE" ? -1 : 1;
    return a.plannedDate.getTime() - b.plannedDate.getTime();
  });
}

function activeSnoozes(user: CurrentUser) {
  return prisma.reminderSnooze.findMany({ where: { userId: user.id, until: { gt: new Date() } }, select: { source: true, entityId: true, until: true } });
}

/** Every reminder this person can see, and what they've snoozed. */
export async function loadReminders(user: CurrentUser): Promise<{ items: ReminderItem[]; snoozes: Awaited<ReturnType<typeof activeSnoozes>> }> {
  const [source, snoozes] = await Promise.all([fetchReminderSource(user), activeSnoozes(user)]);
  return { items: buildReminders(source, new Date()), snoozes };
}

/** What to show now. Snoozed items stay out of the daily digest and the project cards too. */
export async function getReminderItems(user: CurrentUser): Promise<ReminderItem[]> {
  const { items, snoozes } = await loadReminders(user);
  return applySnoozes(items, snoozes, new Date()).visible;
}
