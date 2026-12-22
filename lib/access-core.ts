// What a person may do across the portal, asked as a question ("can this
// person add a deal?") instead of by role name. This file is the only place
// that maps a global role to what it allows; pages, actions and other lib
// files call can() and never compare a role's name. Pure: no database, no
// Next.js, safe in client components and plain Node tests.
//
// Step 1 of docs/USER_ACCESS_PLAN.md: the answers are exactly what the roles
// allowed before. Step 2 works them out from portal levels and ticks instead,
// without touching the callers.
//
// Not here: what someone does inside one project through a membership (the
// membership's own role and ModulePermission rows, lib/rbac-core.ts), and the
// user-management rules that set or show the role value itself
// (lib/user-rules.ts, the Portal accounts screens).
import type { AccessLevel, ModuleName, Role } from "@prisma/client";

const EVERYONE: readonly Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER", "PM", "TEAM_MEMBER", "CLIENT", "LIMITED"];
const LEADERSHIP: readonly Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER"];
const DELIVERY_ORG: readonly Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER", "PM"];

/** Every question, with the roles that may. Keep the comment on each: it's what the question means. */
const RULES = {
  // ── The portal itself ──
  /** Settings (general, project roles, checklist template, integrations, jobs, audit log) and their exports. */
  "settings.manage": ["ADMIN"],
  /** Open Portal accounts and a person's access page. */
  "users.view": ["ADMIN", "TPM", "PM"],
  /** Create, change and deactivate portal accounts. */
  "users.manage": ["ADMIN"],
  /** Open the People registry (rates and competencies hidden). */
  "people.view": DELIVERY_ORG,
  /** Change the People registry: names, contacts, linked accounts, rates, competencies. */
  "people.manage": ["ADMIN"],
  /** Read internal material: the user guide and code review files. Clients and guests are outside people. */
  "internal.read": EVERYONE.filter((r) => r !== "CLIENT" && r !== "LIMITED"),
  /** Permanently delete projects and presales deals, and see deleted deals. */
  "delete.permanent": ["ADMIN"],

  // ── Projects ──
  /** Create, archive, unarchive, delete and restore projects. */
  "projects.manage": ["ADMIN"],
  /** Open every project without being on it. */
  "projects.viewAll": LEADERSHIP,
  /** Change everything on every project. */
  "projects.writeAll": ["ADMIN"],
  /** Be a project's PM: a PM membership writes the project, and they can be picked as a project's PM or a deal's owner. */
  "projects.lead": ["PM"],
  /** On every project: the Team and Activity tabs and where it came from in presales; escalate risks and action items; rename closed sprints. */
  "projects.oversee": ["ADMIN", "TPM"],
  /** Change a checklist item on any project through an override with a reason. */
  "projects.override": ["ADMIN", "TPM"],
  /** Open any project's Team tab and staffing team. */
  "projects.viewTeam": LEADERSHIP,
  /** Add and remove people on any project and set their per-area access. */
  "projects.assignPeople": ["ADMIN"],
  /** See internal columns (health and the like) on the projects list. */
  "projects.internals": DELIVERY_ORG,
  /** Reopen a closed sprint. */
  "sprints.reopen": ["ADMIN"],
  /** Reword a checklist item that came from the template. */
  "templates.reword": ["ADMIN"],
  /** See task history in Delivery. */
  "delivery.history": ["ADMIN", "TPM", "PM"],
  /** Read retros. */
  "retros.view": DELIVERY_ORG,
  /** Read the QMS view (internal evidence links). */
  "qms.view": DELIVERY_ORG,
  /** See any project's staffing roster. */
  "resourcing.view": DELIVERY_ORG,
  /** Change a staffing plan: anywhere, or for a PM on their own projects (checked against the membership by the caller). */
  "staffing.manage": ["ADMIN", "PM"],

  // ── Money ──
  /** Money on every project and client they can see, not only the projects they lead. */
  "money.seeAll": LEADERSHIP,
  /** The competency multipliers in the CPI report. */
  "rates.competency": ["ADMIN"],

  // ── Portfolio, presales, clients, lessons ──
  /** The Portfolio, its timeline and summary, their exports, and health warnings by email. */
  "portfolio.view": LEADERSHIP,
  /** The presales pipeline and dashboard. */
  "presales.view": DELIVERY_ORG,
  /** Add and work presales deals. */
  "presales.write": ["ADMIN", "TPM", "PM"],
  /** The client pages. */
  "clients.view": DELIVERY_ORG,
  /** Add clients and keep their contacts and notes. */
  "clients.edit": ["ADMIN", "TPM", "PM"],
  /** Rename, merge and delete clients. */
  "clients.manage": ["ADMIN"],
  /** The lessons library. */
  "lessons.view": DELIVERY_ORG,

  // ── Personal pages and reminders ──
  /** My Work. */
  "myWork.view": ["ADMIN", "TPM", "PM"],
  /** Act on My Work items (Done, Reschedule); without it, only Snooze. */
  "myWork.act": ["ADMIN", "PM"],
  /** The reminder list and its daily email. */
  "reminders.receive": ["ADMIN", "TPM", "PM"],
  /** My Engagement, when their account is linked to a person. */
  "engagement.view": EVERYONE.filter((r) => r !== "PROGRAM_MANAGER"),
  /** My Engagement in the sidebar even before their account is linked, so the page can say who to ask. */
  "engagement.always": ["LIMITED", "TEAM_MEMBER"],
} satisfies Record<string, readonly Role[]>;

export type Capability = keyof typeof RULES;

type Who = Role | { role: Role } | null | undefined;

/** May this person (or role) do this? Nobody may when there's no one signed in. */
export function can(who: Who, capability: Capability): boolean {
  const role = typeof who === "string" ? who : who?.role;
  return !!role && (RULES[capability] as readonly Role[]).includes(role);
}

/** The roles that may, for database queries ("everyone who gets health warnings"). */
export function rolesWith(capability: Capability): Role[] {
  return [...RULES[capability]];
}

export const ALL_CAPABILITIES = Object.keys(RULES) as Capability[];

/**
 * Access to an area of every project that comes from the role alone, without
 * a membership; null when it only comes through a membership. Management
 * never sees Decision Log and Action Items.
 */
export function allProjectsAccess(role: Role, module: ModuleName): AccessLevel | null {
  if (role === "ADMIN") return "WRITE";
  // Never WRITE through the normal path: changes go through performTpmOverride (lib/rbac.ts).
  if (role === "TPM") return "READ_FULL";
  if (role === "PROGRAM_MANAGER") return module === "DECISION_LOG" || module === "ACTION_ITEMS" ? "NONE" : "READ_FULL";
  return null;
}
