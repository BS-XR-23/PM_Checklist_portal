// The staffing plan's rules (next-release plan, step B). Pure — tested in
// staffing-core.test.ts; lib/staffing.ts applies them to the database.
//
// A project's staffing plan is a list of rows, one role each (ProjectRole),
// filled by a person or empty. Checklist items name an owner role
// (ChecklistItem.ownerRole = ProjectRole.key) and go to whoever fills it,
// else to the Project Manager (lib/schedule.ts effectiveOwner).

import { effectiveOwner, type KeyPeople, type ScheduleItem } from "@/lib/schedule";

/** The role whose holders get "My projects": every project they oversee (app/my-projects). */
export const DELIVERY_MANAGER_ROLE = "DELIVERY_MANAGER";

export type StaffingRowLite = {
  personId: string | null;
  roleKey: string | null;
  endDate: Date | null;
  createdAt: Date;
};

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** A filled row counts until its end date has passed (dates are local midnight; the end date itself still counts). */
export function isRowCurrent(row: { endDate: Date | null }, today: Date = new Date()): boolean {
  return !row.endDate || row.endDate >= startOfDay(today);
}

/** Role key -> the person who fills it now: the earliest-added filled row that hasn't ended. */
export function roleHolders(rows: StaffingRowLite[], today: Date = new Date()): KeyPeople {
  const holders: KeyPeople = {};
  const sorted = [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const r of sorted) {
    if (!r.roleKey || !r.personId || !isRowCurrent(r, today)) continue;
    if (!holders[r.roleKey]) holders[r.roleKey] = r.personId;
  }
  return holders;
}

/** Roles on the plan with nobody filling them now, in the order given. */
export function unfilledRoles<R extends StaffingRowLite>(rows: R[], today: Date = new Date()): string[] {
  const filled = roleHolders(rows, today);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of rows) {
    if (!r.roleKey || seen.has(r.roleKey)) continue;
    seen.add(r.roleKey);
    if (!filled[r.roleKey]) out.push(r.roleKey);
  }
  return out;
}

const CLOSED = new Set(["COMPLETED", "NOT_APPLICABLE"]);

/**
 * After the staffing plan changes, which open items move to whom. An item
 * moves when its role's owner changed and it was unassigned or still with
 * the previous owner (the role's previous holder, or the Project Manager it
 * had fallen back to). Items someone reassigned by hand keep their owner.
 */
export function ownershipChanges(items: ScheduleItem[], before: KeyPeople, after: KeyPeople): { personId: string; ids: string[] }[] {
  const byPerson = new Map<string, string[]>();
  for (const item of items) {
    if (!item.ownerRole || CLOSED.has(item.status)) continue;
    const prev = effectiveOwner(item.ownerRole, before);
    const next = effectiveOwner(item.ownerRole, after);
    if (!next || next === prev) continue;
    const unassigned = !item.ownerPersonId && !item.owner;
    const withPrevious = prev !== null && item.ownerPersonId === prev;
    if (!unassigned && !withPrevious) continue;
    byPerson.set(next, [...(byPerson.get(next) ?? []), item.id]);
  }
  return Array.from(byPerson.entries()).map(([personId, ids]) => ({ personId, ids }));
}

/** A stable key for a new role, from its name: "Lead Web" -> "LEAD_WEB" (suffixed when taken). */
export function roleKeyFromName(name: string, taken: Iterable<string>): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toUpperCase()
      .slice(0, 40) || "ROLE";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}_${n}`)) return `${base}_${n}`;
}
