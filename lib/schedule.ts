// Project scheduling rules for the New Project wizard and the Setup tab:
// planned dates from due rules, default owners from key people, project-type
// profiles, and re-planning. Pure functions only (no DB) so they're unit
// tested in lib/schedule.test.ts; lib/project-setup.ts applies them.
//
// Dates follow the rest of the portal: a date-only value is stored as local
// midnight (parseDateInput in lib/format.ts), so day arithmetic here uses the
// local calendar (setDate), never raw milliseconds, to stay correct across
// DST changes.

export const OWNER_ROLES = ["PM", "TECH_LEAD", "QA_LEAD", "DEVOPS", "CREATIVE_LEAD"] as const;
export type OwnerRole = (typeof OWNER_ROLES)[number];

export const OWNER_ROLE_LABELS: Record<OwnerRole, string> = {
  PM: "Project Manager",
  TECH_LEAD: "Tech Lead",
  QA_LEAD: "QA Lead",
  DEVOPS: "DevOps Engineer",
  CREATIVE_LEAD: "Creative Lead",
};

export const PROJECT_TYPES = ["VR", "AR", "WEBXR", "NON_XR"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  VR: "VR",
  AR: "AR",
  WEBXR: "WebXR",
  NON_XR: "Non-XR",
};

export const DUE_ANCHORS = ["START", "END"] as const;
export type DueAnchor = (typeof DUE_ANCHORS)[number];

export type DueRule = { dueAnchor: string | null; dueOffsetDays: number | null };

export function isOwnerRole(v: unknown): v is OwnerRole {
  return typeof v === "string" && (OWNER_ROLES as readonly string[]).includes(v);
}
export function isProjectType(v: unknown): v is ProjectType {
  return typeof v === "string" && (PROJECT_TYPES as readonly string[]).includes(v);
}
export function isDueAnchor(v: unknown): v is DueAnchor {
  return typeof v === "string" && (DUE_ANCHORS as readonly string[]).includes(v);
}

// Offsets in the template are written for a ~4-month project. A shorter
// project compresses them proportionally (never below a quarter), so a
// 6-week project doesn't schedule Kickoff after the end date.
export const REFERENCE_DURATION_DAYS = 120;
export const MIN_OFFSET_SCALE = 0.25;

export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

/** Whole calendar days from a to b (b - a), local midnight to local midnight. */
export function daysBetween(a: Date, b: Date): number {
  const ma = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const mb = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((mb - ma) / 86_400_000);
}

export function offsetScale(start: Date | null, end: Date | null): number {
  if (!start || !end) return 1;
  const duration = daysBetween(start, end);
  if (duration <= 0) return MIN_OFFSET_SCALE;
  return Math.min(1, Math.max(MIN_OFFSET_SCALE, duration / REFERENCE_DURATION_DAYS));
}

/** The planned date a due rule gives for this project, or null when the rule or the anchor date is missing. */
export function computePlannedDate(rule: DueRule, start: Date | null, end: Date | null): Date | null {
  if (!isDueAnchor(rule.dueAnchor) || rule.dueOffsetDays === null || rule.dueOffsetDays === undefined) return null;
  const anchor = rule.dueAnchor === "START" ? start : end;
  if (!anchor) return null;
  return addDays(anchor, Math.round(rule.dueOffsetDays * offsetScale(start, end)));
}

// ---------------------------------------------------------------------------
// Template defaults — mirrored in the 20261208120000 migration's SQL, which
// sets them on the live template. Used for new template items and for a
// from-scratch template seed.
// ---------------------------------------------------------------------------

const STAGE_RULES: Record<string, Record<string, [DueAnchor, number]>> = {
  PM: { Initiation: ["START", 7], Planning: ["START", 21], Kickoff: ["START", 28], Development: ["END", -14], Release: ["END", -7], Closing: ["END", 14] },
  DELIVERY_QA: { "Test Planning": ["START", 28], "Functional Testing": ["END", -21], "Device Testing": ["END", -21], Regression: ["END", -14], UAT: ["END", -10] },
  DEVOPS: { Infrastructure: ["START", 21], "CI/CD": ["START", 35], Security: ["START", 42], Monitoring: ["END", -14] },
  CREATIVE_XR: { Storyboard: ["START", 14], UX: ["START", 28], Assets: ["START", 35], "3D": ["START", 42], "XR Validation": ["END", -21] },
  DEV: { "Development Readiness": ["START", 21], "Development Execution": ["END", -21], "Quality Gate": ["END", -14], "Development Completion": ["END", -7] },
};

// Items whose stage default is wrong for them, matched by the start of their text.
const TEXT_RULES: { type: string; startsWith: string; rule: [DueAnchor, number] }[] = [
  { type: "DEVOPS", startsWith: "Deploy release candidate to UAT", rule: ["END", -14] },
  { type: "DEVOPS", startsWith: "Schedule and execute production deployment", rule: ["END", -3] },
  { type: "DEVOPS", startsWith: "Run SAST/DAST", rule: ["END", -14] },
];

const TYPE_OWNER: Record<string, OwnerRole> = {
  PM: "PM",
  DELIVERY_QA: "QA_LEAD",
  DEVOPS: "DEVOPS",
  CREATIVE_XR: "CREATIVE_LEAD",
  DEV: "TECH_LEAD",
};

export function defaultRuleFor(
  type: string,
  stage: string,
  itemText: string,
  isRecurring: boolean
): { dueAnchor: DueAnchor | null; dueOffsetDays: number | null; ownerRole: OwnerRole | null } {
  const ownerRole = TYPE_OWNER[type] ?? null;
  // Recurring cadence items have no single due date (see isTrackedChecklistItem).
  if (isRecurring) return { dueAnchor: null, dueOffsetDays: null, ownerRole };
  const byText = TEXT_RULES.find((r) => r.type === type && itemText.startsWith(r.startsWith));
  const rule = byText?.rule ?? STAGE_RULES[type]?.[stage];
  return rule ? { dueAnchor: rule[0], dueOffsetDays: rule[1], ownerRole } : { dueAnchor: null, dueOffsetDays: null, ownerRole };
}

// Default profile exclusions, matched by the start of the item text.
const PROFILE_NA_RULES: { type: string; startsWith: string; types: ProjectType[] }[] = [
  { type: "PM", startsWith: "Submit and obtain platform/app-store certification", types: ["WEBXR"] },
  { type: "CREATIVE_XR", startsWith: "Validate interactions and comfort on the target headsets", types: ["NON_XR"] },
  { type: "CREATIVE_XR", startsWith: "Check the build against the store content and design guidelines", types: ["WEBXR", "NON_XR"] },
  { type: "DEVOPS", startsWith: "Validate build pipeline (Unity", types: ["NON_XR"] },
];

export function defaultNotApplicableFor(type: string, itemText: string): ProjectType[] {
  return PROFILE_NA_RULES.find((r) => r.type === type && itemText.startsWith(r.startsWith))?.types ?? [];
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

const PROFILE_NOTE_SUFFIX = "(project-type profile)";

export function profileNaNote(type: ProjectType): string {
  return `N/A: not used on ${PROJECT_TYPE_LABELS[type]} projects ${PROFILE_NOTE_SUFFIX}`;
}

export function isProfileNaNote(notes: string | null | undefined): boolean {
  return !!notes && notes.startsWith("N/A: not used on ") && notes.endsWith(PROFILE_NOTE_SUFFIX);
}

export type ProfileItem = { id: string; status: string; notes: string | null; notApplicableFor: string[] };
export type ProfileChange = { id: string; status: "NOT_APPLICABLE" | "NOT_STARTED"; notes: string | null };

/**
 * What a project-type change does to the checklist. Marks untouched items
 * the profile excludes as N/A (with a reason, which QMS needs), and returns
 * items an earlier profile excluded to Not Started when the new one doesn't.
 * Items a person has touched are left alone.
 */
export function profileChanges(items: ProfileItem[], projectType: string | null): ProfileChange[] {
  const changes: ProfileChange[] = [];
  for (const item of items) {
    const excluded = isProjectType(projectType) && item.notApplicableFor.includes(projectType);
    const untouched = item.status === "NOT_STARTED" && !item.notes;
    const markedByProfile = item.status === "NOT_APPLICABLE" && isProfileNaNote(item.notes);
    if (excluded && untouched) {
      changes.push({ id: item.id, status: "NOT_APPLICABLE", notes: profileNaNote(projectType as ProjectType) });
    } else if (excluded && markedByProfile && item.notes !== profileNaNote(projectType as ProjectType)) {
      changes.push({ id: item.id, status: "NOT_APPLICABLE", notes: profileNaNote(projectType as ProjectType) });
    } else if (!excluded && markedByProfile) {
      changes.push({ id: item.id, status: "NOT_STARTED", notes: null });
    }
  }
  return changes;
}

// ---------------------------------------------------------------------------
// Filling, re-planning and re-assigning
// ---------------------------------------------------------------------------

export type ScheduleItem = {
  id: string;
  status: string;
  isRecurring: boolean;
  plannedDate: Date | null;
  ownerPersonId: string | null;
  owner?: string | null;
  dueAnchor: string | null;
  dueOffsetDays: number | null;
  ownerRole: string | null;
};

export type KeyPeople = Partial<Record<OwnerRole, string>>; // role -> personId

export type FillChange = { id: string; plannedDate?: Date; ownerPersonId?: string };

/**
 * Fills what's empty on items nobody has started: a planned date from the
 * due rule, and an owner from the key person for the item's owner role.
 * Never overwrites a date or owner someone already set.
 */
export function fillSchedule(items: ScheduleItem[], start: Date | null, end: Date | null, keyPeople: KeyPeople): FillChange[] {
  const changes: FillChange[] = [];
  for (const item of items) {
    if (item.status !== "NOT_STARTED") continue;
    const change: FillChange = { id: item.id };
    if (!item.isRecurring && !item.plannedDate) {
      const date = computePlannedDate(item, start, end);
      if (date) change.plannedDate = date;
    }
    if (!item.ownerPersonId && !item.owner && isOwnerRole(item.ownerRole) && keyPeople[item.ownerRole]) {
      change.ownerPersonId = keyPeople[item.ownerRole];
    }
    if (change.plannedDate || change.ownerPersonId) changes.push(change);
  }
  return changes;
}

export type ShiftChange = { id: string; from: Date; to: Date };

/**
 * Moving the project's start or end date shifts every not-started, dated,
 * one-off item by the same number of days: start-anchored items (and items
 * with no rule, such as ones a PM added) follow the start date, end-anchored
 * items follow the end date.
 */
export function rescheduleChanges(
  items: ScheduleItem[],
  oldDates: { start: Date | null; end: Date | null },
  newDates: { start: Date | null; end: Date | null }
): ShiftChange[] {
  const startDelta = oldDates.start && newDates.start ? daysBetween(oldDates.start, newDates.start) : 0;
  const endDelta = oldDates.end && newDates.end ? daysBetween(oldDates.end, newDates.end) : 0;
  const changes: ShiftChange[] = [];
  for (const item of items) {
    if (item.status !== "NOT_STARTED" || item.isRecurring || !item.plannedDate) continue;
    const delta = item.dueAnchor === "END" ? endDelta : startDelta;
    if (delta === 0) continue;
    changes.push({ id: item.id, from: item.plannedDate, to: addDays(item.plannedDate, delta) });
  }
  return changes;
}

/**
 * A new key person for a role takes over that role's open items that are
 * unassigned or still assigned to the previous key person. Items someone
 * reassigned by hand to anyone else keep their owner.
 */
export function reassignChanges(items: ScheduleItem[], role: OwnerRole, previousPersonId: string | null, newPersonId: string | null): string[] {
  if (!newPersonId || newPersonId === previousPersonId) return [];
  return items
    .filter((i) => i.ownerRole === role && i.status !== "COMPLETED" && i.status !== "NOT_APPLICABLE")
    .filter((i) => (!i.ownerPersonId && !i.owner) || (previousPersonId !== null && i.ownerPersonId === previousPersonId))
    .map((i) => i.id);
}

/** A best guess at the project type from free text such as a deal's technology field. */
export function guessProjectType(...texts: (string | null | undefined)[]): ProjectType | null {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  if (!t) return null;
  if (t.includes("webxr")) return "WEBXR";
  if (/\b(vr|virtual reality|quest|vision pro|pcvr|steamvr)\b/.test(t)) return "VR";
  if (/\b(ar|augmented reality|arkit|arcore)\b/.test(t)) return "AR";
  return null;
}

/** role -> personId from a project's engagements (first holder wins if data ever disagrees). */
export function keyPeopleFrom(engagements: { personId: string; keyRoles: string[] }[]): KeyPeople {
  const out: KeyPeople = {};
  for (const e of engagements) for (const r of e.keyRoles) if (isOwnerRole(r) && !out[r]) out[r] = e.personId;
  return out;
}

/** Groups key people by person, so each person gets one engagement listing all their roles. */
export function rolesByPerson(keyPeople: KeyPeople): Map<string, OwnerRole[]> {
  const map = new Map<string, OwnerRole[]>();
  for (const role of OWNER_ROLES) {
    const personId = keyPeople[role];
    if (!personId) continue;
    map.set(personId, [...(map.get(personId) ?? []), role]);
  }
  return map;
}
