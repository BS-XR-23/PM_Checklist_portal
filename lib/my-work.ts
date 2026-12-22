// My Work quick actions: which reminders can be marked done or rescheduled
// from the list, the reschedule/snooze choices, and hiding snoozed items.
// Pure (no DB) — tested in my-work.test.ts; the actions are app/my-work/actions.ts.
import type { Role } from "@prisma/client";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

/** Who has a My Work page: Management stays at the Portfolio's level, and a client or guest never sees item-level reminders. */
export const hasMyWork = (role: Role): boolean => can(role, "myWork.view");

export const REMINDER_SOURCES = ["CHECKLIST", "ACTION_ITEM", "DEPENDENCY", "PRESALES_OPPORTUNITY", "PRESALES_ACTION_ITEM", "PRESALES_STALE"] as const;
export type ReminderSource = (typeof REMINDER_SOURCES)[number];
/** Steps waiting for someone (lib/my-day-core.ts): done on their own page, so from here they can only be snoozed. */
export const STEP_SOURCES = ["CR_SIGNOFF", "CR_DECISION", "CR_WBS", "MILESTONE_SIGNOFF", "RELEASE_APPROVAL", "UAT_SIGNOFF", "UAT_REJECTED", "ESCALATION"] as const;
export type StepSource = (typeof STEP_SOURCES)[number];
export type WorkSource = ReminderSource | StepSource;
export const isReminderSource = (source: WorkSource): source is ReminderSource => (REMINDER_SOURCES as readonly string[]).includes(source);

/** Done in one click. A checklist item opens "complete with evidence" instead; a deal or a stale deal isn't "done". */
export function canMarkDone(source: WorkSource): boolean {
  return source === "ACTION_ITEM" || source === "DEPENDENCY" || source === "PRESALES_ACTION_ITEM";
}

/** Every reminder with its own date can be moved; "no activity" on a deal can only be snoozed. */
export function canReschedule(source: WorkSource): boolean {
  return isReminderSource(source) && source !== "PRESALES_STALE";
}

export const MAX_SNOOZE_DAYS = 90;

const DAY_MS = 86_400_000;

function startOfDay(d: Date): Date {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  return s;
}

/** The next working day: Bangladesh weekend is Friday and Saturday. */
export function nextWorkingDay(from: Date, weekend: number[] = [5, 6]): Date {
  let d = new Date(startOfDay(from).getTime() + DAY_MS);
  while (weekend.includes(d.getDay())) d = new Date(d.getTime() + DAY_MS);
  return d;
}

/** Quick choices for rescheduling or snoozing, shown as buttons. */
export function quickDates(today: Date): { label: string; date: Date }[] {
  const t = startOfDay(today);
  return [
    { label: "Next working day", date: nextWorkingDay(t) },
    { label: "In 3 days", date: new Date(t.getTime() + 3 * DAY_MS) },
    { label: "In a week", date: new Date(t.getTime() + 7 * DAY_MS) },
  ];
}

/** A snooze date must be after today and within 90 days. Throws a message for the person. */
export function validateSnoozeUntil(until: Date, today: Date): Date {
  const u = startOfDay(until);
  const t = startOfDay(today);
  if (Number.isNaN(u.getTime()) || u.getTime() <= t.getTime()) throw new UserError("Snooze until a day after today.");
  if (u.getTime() > t.getTime() + MAX_SNOOZE_DAYS * DAY_MS) throw new UserError(`Snooze for ${MAX_SNOOZE_DAYS} days at most.`);
  return u;
}

export function snoozeKey(source: string, entityId: string): string {
  return `${source}|${entityId}`;
}

/** Splits reminders into the ones to show and the ones snoozed until a later day. */
export function applySnoozes<T extends { source: string; entityId: string }>(
  items: T[],
  snoozes: { source: string; entityId: string; until: Date }[],
  now: Date
): { visible: T[]; snoozed: (T & { snoozedUntil: Date })[] } {
  const active = new Map(snoozes.filter((s) => s.until.getTime() > now.getTime()).map((s) => [snoozeKey(s.source, s.entityId), s.until]));
  const visible: T[] = [];
  const snoozed: (T & { snoozedUntil: Date })[] = [];
  for (const item of items) {
    const until = active.get(snoozeKey(item.source, item.entityId));
    if (until) snoozed.push({ ...item, snoozedUntil: until });
    else visible.push(item);
  }
  return { visible, snoozed };
}
