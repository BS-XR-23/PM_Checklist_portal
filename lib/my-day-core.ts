// My Work as a daily page (roadmap P5.2): what's on this person today and
// this week, which steps wait for them, and what they're waiting for from
// others. Pure — tested in my-day-core.test.ts; lib/my-day.ts loads the data.
//
// The reminders come from lib/notifications.ts. The steps are pending states
// the portal already holds. Invoices to raise aren't one of them: the daily
// job adds those as action items (lib/jobs/auto-flags.ts).
import type { ReminderItem } from "@/lib/notifications";
import { isReminderSource, type StepSource, type WorkSource } from "@/lib/my-work";
import { isCrAgreed, isRiskOpen } from "@/lib/risks";

export type Viewer = { personId: string | null; name: string; /** Super Admin and Admin: every project and deal. */ oversees: boolean };
/** An active project in the viewer's scope. `mine`: they're its PM. */
export type DayProject = { id: string; name: string; client: string | null; pmName: string | null; mine: boolean };

export type DayItem = {
  source: WorkSource;
  entityId: string;
  href: string;
  itemText: string;
  /** Project or deal name. */
  contextLabel: string;
  detail: string | null;
  /** Who it waits for; null when it's the viewer. */
  who: string | null;
  date: Date | null;
  /** DUE: a date to meet. SINCE: how long it has waited. */
  dateKind: "DUE" | "SINCE";
};

export type StepData = {
  changeRequests: { id: string; projectId: string; crCode: string; title: string; status: string; clientSignoff: string; wbsUpdated: string; dateRaised: Date | null }[];
  milestones: { id: string; projectId: string; name: string; status: string; actualDate: Date | null; clientSignoff: string | null }[];
  releases: { id: string; projectId: string; version: string; name: string; type: string; releaseDate: Date | null; deploymentStatus: string; approvalStatus: string; uatSignoffStatus: string; uatCases: number }[];
  escalations: { kind: "risk" | "action"; id: string; projectId: string; description: string; status: string; escalatedAt: Date; escalatedBy: string | null; note: string | null }[];
  /** Not received, whatever their priority; the urgent overdue ones are reminders already. */
  dependencies: { id: string; projectId: string; description: string; responsible: string | null; expectedDate: Date }[];
};

export type MyDay = { today: DayItem[]; week: DayItem[]; onMe: DayItem[]; onOthers: DayItem[] };

export const NO_OWNER = "No owner yet";
export const THE_CLIENT = "The client";
const OUTSIDE = "Someone outside the team";
export const WEEK_DAYS = 7;

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
/** Calendar days from today; negative is past. */
export const daysAway = (d: Date, today: Date) => Math.round((midnight(d) - midnight(today)) / 86_400_000);
const same = (a: string | null | undefined, b: string | null | undefined) => !!a?.trim() && a.trim().toLowerCase() === b?.trim().toLowerCase();

function isMe(owner: ReminderItem["owner"], me: Viewer): boolean {
  // An account with no People record can only be matched by name.
  return owner.personId && me.personId ? owner.personId === me.personId : same(owner.name, me.name);
}

/** null: theirs to do. A name: who it waits for. undefined: not this person's business. */
function waitsFor(r: ReminderItem, me: Viewer, project: DayProject | undefined): string | null | undefined {
  if (r.source === "DEPENDENCY") return r.owner.name?.trim() || OUTSIDE;
  if (isMe(r.owner, me)) return null;
  const other = r.owner.name?.trim() || null;
  if (r.projectId) {
    if (other) return other;
    return project?.mine ? null : project?.pmName || NO_OWNER;
  }
  // Every PM can open every deal, but only their own ones are their work.
  const myDeal = !!r.dealOwnerId && r.dealOwnerId === me.personId;
  if (myDeal) return other;
  return me.oversees ? other || NO_OWNER : undefined;
}

const fromReminder = (r: ReminderItem, who: string | null): DayItem => ({
  source: r.source,
  entityId: r.entityId,
  href: r.href,
  itemText: r.source === "PRESALES_STALE" ? "No recent activity on this deal" : r.itemText,
  contextLabel: r.contextLabel,
  detail: r.escalatedBy ? `Escalated by ${r.escalatedBy}` : r.source === "CHECKLIST" ? r.context : null,
  who,
  date: r.plannedDate,
  dateKind: "DUE",
});

/** Only what the viewer has to do themselves, for Today and This week. */
export function myReminders(reminders: ReminderItem[], me: Viewer, projects: Map<string, DayProject>): DayItem[] {
  return reminders.filter((r) => waitsFor(r, me, r.projectId ? projects.get(r.projectId) : undefined) === null).map((r) => fromReminder(r, null));
}

export const isForToday = (i: DayItem, today: Date) => !!i.date && daysAway(i.date, today) <= 0;

function steps(data: StepData, me: Viewer, projects: Map<string, DayProject>, today: Date): DayItem[] {
  const out: DayItem[] = [];
  const add = (projectId: string, by: "PM" | "CLIENT" | { who: string | null }, s: { source: StepSource; id: string; path: string; text: string; detail?: string | null; date: Date | null; dateKind?: DayItem["dateKind"] }) => {
    const p = projects.get(projectId);
    if (!p) return;
    const who = by === "CLIENT" ? p.client?.trim() || THE_CLIENT : by === "PM" ? (p.mine ? null : p.pmName || NO_OWNER) : by.who;
    out.push({ source: s.source, entityId: s.id, href: `/projects/${projectId}/${s.path}`, itemText: s.text, contextLabel: p.name, detail: s.detail ?? null, who, date: s.date, dateKind: s.dateKind ?? "SINCE" });
  };

  for (const c of data.changeRequests) {
    const link = { id: c.id, path: `change-requests?item=${c.id}`, date: c.dateRaised };
    const label = `${c.crCode}: ${c.title}`;
    const agreed = isCrAgreed(c.status);
    if (c.status !== "Proposed" && !agreed) continue;
    if (c.clientSignoff === "Pending") add(c.projectId, "CLIENT", { ...link, source: "CR_SIGNOFF", text: `Sign off change request ${label}` });
    else if (!agreed) add(c.projectId, "PM", { ...link, source: "CR_DECISION", text: `Approve or reject ${label}`, detail: "The client has signed off" });
    if (agreed && c.wbsUpdated !== "Yes") add(c.projectId, "PM", { ...link, source: "CR_WBS", text: `Update the WBS for ${label}`, detail: `${c.status}, WBS not updated` });
  }

  for (const m of data.milestones) {
    // No payment record: an internal milestone, which nobody asked the client to sign.
    if (m.status === "COMPLETED" && m.clientSignoff === "Pending") add(m.projectId, "CLIENT", { source: "MILESTONE_SIGNOFF", id: m.id, path: "milestones", text: `Sign off milestone "${m.name}"`, date: m.actualDate });
  }

  const latestUat = new Map<string, StepData["releases"][number]>();
  for (const r of data.releases) {
    const planned = r.deploymentStatus === "Planned" || r.deploymentStatus === "In Progress";
    if (planned && r.approvalStatus === "Pending" && r.releaseDate && daysAway(r.releaseDate, today) <= WEEK_DAYS)
      add(r.projectId, "PM", { source: "RELEASE_APPROVAL", id: r.id, path: "delivery/releases", text: `Approve or reject release ${r.version} (${r.name})`, date: r.releaseDate, dateKind: "DUE" });
    // A newer build in the client's hands replaces the older one's sign-off.
    if (r.deploymentStatus === "Deployed" && (r.type === "UAT" || r.uatCases > 0)) {
      const seen = latestUat.get(r.projectId);
      if (!seen || (r.releaseDate?.getTime() ?? 0) > (seen.releaseDate?.getTime() ?? 0)) latestUat.set(r.projectId, r);
    }
  }
  latestUat.forEach((r) => {
    const link = { id: r.id, path: "delivery/releases", date: r.releaseDate };
    if (r.uatSignoffStatus === "Pending") add(r.projectId, "CLIENT", { ...link, source: "UAT_SIGNOFF", text: `Sign off UAT for release ${r.version} (${r.name})` });
    else if (r.uatSignoffStatus === "Rejected") add(r.projectId, "PM", { ...link, source: "UAT_REJECTED", text: `Agree the fixes for release ${r.version} (${r.name})`, detail: "The client rejected UAT" });
  });

  for (const e of data.escalations) {
    if (e.kind === "risk" ? !isRiskOpen(e.status) : e.status === "Done") continue;
    const p = projects.get(e.projectId);
    if (!p) continue;
    // The PM escalates upwards; anyone else escalates to the PM.
    const byPm = p.mine ? same(e.escalatedBy, me.name) : same(e.escalatedBy, p.pmName);
    const who = byPm ? (p.mine ? "Super Admin or Admin" : null) : p.mine ? null : p.pmName || NO_OWNER;
    add(e.projectId, { who }, {
      source: "ESCALATION",
      id: e.id,
      path: e.kind === "risk" ? `risks?item=${e.id}` : "decisions#action-items",
      text: e.description,
      detail: `Escalated${e.escalatedBy ? ` by ${same(e.escalatedBy, me.name) ? "you" : e.escalatedBy}` : ""}${e.note ? `: ${e.note}` : ""}`,
      date: e.escalatedAt,
    });
  }
  return out;
}

const time = (i: DayItem) => i.date?.getTime() ?? Infinity;
const byDate = (a: DayItem, b: DayItem) => time(a) - time(b);

/** Everything on the day page, before snoozes. Each thing appears once. */
export function buildDayItems(reminders: ReminderItem[], data: StepData, me: Viewer, projects: Map<string, DayProject>, today: Date): DayItem[] {
  const escalated = new Set(data.escalations.filter((e) => e.kind === "action").map((e) => e.id));
  const taken = new Set<string>();
  const items: DayItem[] = [];
  for (const r of reminders) {
    const who = waitsFor(r, me, r.projectId ? projects.get(r.projectId) : undefined);
    if (who === undefined) continue;
    // Someone else's escalated action item shows as the escalation, which may be waiting for the viewer.
    if (who !== null && r.source === "ACTION_ITEM" && escalated.has(r.entityId)) continue;
    taken.add(r.entityId);
    items.push(fromReminder(r, who));
  }
  items.push(...steps({ ...data, escalations: data.escalations.filter((e) => !taken.has(e.id)) }, me, projects, today));
  for (const d of data.dependencies) {
    const p = projects.get(d.projectId);
    if (!p || taken.has(d.id) || daysAway(d.expectedDate, today) > WEEK_DAYS) continue;
    items.push({ source: "DEPENDENCY", entityId: d.id, href: `/projects/${p.id}/dependencies`, itemText: d.description, contextLabel: p.name, detail: null, who: d.responsible?.trim() || OUTSIDE, date: d.expectedDate, dateKind: "DUE" });
  }
  return items;
}

export function splitDay(items: DayItem[], today: Date): MyDay {
  const mine = items.filter((i) => i.who === null);
  const due = mine.filter((i) => isReminderSource(i.source)).sort(byDate);
  return {
    today: due.filter((i) => isForToday(i, today)),
    week: due.filter((i) => !isForToday(i, today)),
    onMe: mine.filter((i) => !isReminderSource(i.source)).sort(byDate),
    onOthers: items.filter((i) => i.who !== null).sort(byDate),
  };
}

/** One group per person or party to chase, the most overdue first. */
export function groupByWho(items: DayItem[], today: Date): { who: string; late: number; items: DayItem[] }[] {
  const groups = new Map<string, { who: string; late: number; items: DayItem[] }>();
  for (const i of items) {
    const key = (i.who ?? "").toLowerCase();
    const g = groups.get(key) ?? { who: i.who ?? "", late: 0, items: [] };
    g.items.push(i);
    if (i.dateKind === "DUE" && i.date && daysAway(i.date, today) < 0) g.late++;
    groups.set(key, g);
  }
  return Array.from(groups.values()).sort((a, b) => b.late - a.late || b.items.length - a.items.length || a.who.localeCompare(b.who));
}

/** "3 days overdue", "Due today", "Waiting 12 days" */
export function whenText(i: Pick<DayItem, "date" | "dateKind">, today: Date): string {
  if (!i.date) return "";
  const n = daysAway(i.date, today);
  const days = (x: number) => `${x} day${x === 1 ? "" : "s"}`;
  if (i.dateKind === "SINCE") return n < 0 ? `Waiting ${days(-n)}` : "New today";
  if (n < 0) return `${days(-n)} overdue`;
  return n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due in ${days(n)}`;
}
