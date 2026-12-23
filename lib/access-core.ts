// What a person may do across the portal, asked as a question ("can this
// person add a deal?"). This file is the only place that turns a portal level
// and ticks into what they allow; pages, actions and other lib files call
// can() and never compare a level's name. Pure: no database, no Next.js, safe
// in client components and plain Node tests.
//
// docs/USER_ACCESS_PLAN.md: step 1 put every question here; step 2a answers
// them from the portal level, the "Presales & clients" tick and whether the
// person is PM on a project, instead of the old global role; step 2b adds the
// "View all projects" tick and lets Admins assign people; step 2c adds the
// "Sees money" tick.
//
// Not here: what someone does inside one project through a membership (its
// project role and ModulePermission rows, lib/rbac-core.ts), and the
// user-management rules that set the role itself (lib/user-rules.ts).
import type { AccessLevel, ModuleName, PortalLevel, Prisma, Role } from "@prisma/client";

/** What the questions are answered from. CurrentUser (lib/rbac.ts) has these. */
export type AccessSubject = {
  level: PortalLevel;
  /** The "Presales & clients" tick. */
  presalesAccess: boolean;
  /** The "View all projects" tick: a Project user reads every project, without money unless they also see money. */
  viewAllProjects: boolean;
  /** The "Sees money" tick. A Super Admin always sees money and a Guest never does, whatever it says. */
  seesMoney: boolean;
  /** PM on at least one project that isn't deleted. */
  leadsProjects: boolean;
};

/** Counts as leading projects (AccessSubject.leadsProjects): a PM membership on a project that isn't deleted. A ProjectMembership filter. */
export const LEADS_PROJECTS = { accessRole: "PM", project: { deletedAt: null } } satisfies Prisma.ProjectMembershipWhereInput;

/**
 * What an account with an old global role became in step 2a: the same mapping
 * as the migration's trigger (prisma/migrations/20261229120000_portal_levels),
 * with a PM assumed to manage at least one project. Tests describe people by
 * their old role through this.
 */
export function subjectFromOldRole(role: Role, leadsProjects = role === "PM"): AccessSubject {
  const level: Record<Role, PortalLevel> = { ADMIN: "SUPER_ADMIN", TPM: "ADMIN", PROGRAM_MANAGER: "MANAGEMENT", PM: "PROJECT_USER", TEAM_MEMBER: "PROJECT_USER", CLIENT: "GUEST", LIMITED: "GUEST" };
  return {
    level: level[role],
    presalesAccess: role === "ADMIN" || role === "TPM" || role === "PM",
    viewAllProjects: false,
    seesMoney: role === "ADMIN" || role === "TPM" || role === "PROGRAM_MANAGER",
    leadsProjects,
  };
}

/** Just the fields access is decided from, for passing to client components. */
export const accessSubjectOf = (who: AccessSubject): AccessSubject => ({
  level: who.level,
  presalesAccess: who.presalesAccess,
  viewAllProjects: who.viewAllProjects,
  seesMoney: who.seesMoney,
  leadsProjects: who.leadsProjects,
});

type Rule = (s: AccessSubject) => boolean;

const levels =
  (...allowed: PortalLevel[]): Rule =>
  (s) =>
    allowed.includes(s.level);
/** A Project user who is PM on at least one project: gets the pages PMs work from. */
const leadsAProject: Rule = (s) => s.level === "PROJECT_USER" && s.leadsProjects;
const either =
  (...rules: Rule[]): Rule =>
  (s) =>
    rules.some((r) => r(s));

const superAdmin = levels("SUPER_ADMIN");
const leadership = levels("SUPER_ADMIN", "ADMIN", "MANAGEMENT");
const deliveryOrg = either(leadership, leadsAProject);
/** Ticks never give a Guest anything: guests only read. */
const presalesTick: Rule = (s) => s.level !== "GUEST" && s.presalesAccess;
const viewAllTick: Rule = (s) => s.level === "PROJECT_USER" && s.viewAllProjects;
/** Money: always for a Super Admin, never for a Guest, otherwise the Sees money tick. */
const moneyTick: Rule = (s) => s.level === "SUPER_ADMIN" || (s.level !== "GUEST" && s.seesMoney);

/** Every question, with who may. Keep the comment on each: it's what the question means. */
const RULES = {
  // ── The portal itself ──
  /** Settings (general, project roles, checklist template, integrations, jobs, audit log) and their exports. */
  "settings.manage": superAdmin,
  /** Open Portal accounts and a person's access page. */
  "users.view": either(levels("SUPER_ADMIN", "ADMIN"), leadsAProject),
  /** Create, change, deactivate and delete any portal account, and reset passwords. */
  "users.manage": superAdmin,
  /** Create Project user and Guest accounts, move accounts between those two, and set their Presales & clients and View all projects ticks (lib/user-rules.ts mayChangeAccount). */
  "users.assign": levels("SUPER_ADMIN", "ADMIN"),
  /** Open the People registry (rates and competencies hidden). */
  "people.view": deliveryOrg,
  /** Change the People registry: names, contacts, linked accounts, rates, competencies. */
  "people.manage": superAdmin,
  /** Read internal material: the user guide and code review files. Guests are outside people. */
  "internal.read": (s) => s.level !== "GUEST",
  /** Permanently delete projects and presales deals, and see deleted deals. */
  "delete.permanent": superAdmin,

  // ── Projects ──
  /** Create, archive, unarchive, delete and restore projects. */
  "projects.manage": superAdmin,
  /** Oversee every project without being on it: the projects list, My Work, alerts and reports of all of them. */
  "projects.viewAll": leadership,
  /** Open and read every project without being on it, through the level or the View all projects tick. */
  "projects.readAll": either(leadership, viewAllTick),
  /** Change everything on every project. */
  "projects.writeAll": superAdmin,
  /** PM on at least one project: their PM memberships write, and they get the pages PMs work from. */
  "projects.lead": leadsAProject,
  /** Can be made a project's PM, or own a deal that becomes a project. */
  "projects.pmCandidate": levels("PROJECT_USER"),
  /** On every project: the Team and Activity tabs and where it came from in presales; escalate risks and action items; rename closed sprints. */
  "projects.oversee": levels("SUPER_ADMIN", "ADMIN"),
  /** Change a checklist item on any project through an override with a reason. */
  "projects.override": levels("SUPER_ADMIN", "ADMIN"),
  /** Open any project's Team tab and staffing team. */
  "projects.viewTeam": leadership,
  /** Add and remove people on any project, set their project role and their per-area access. */
  "projects.assignPeople": levels("SUPER_ADMIN", "ADMIN"),
  /** See internal columns (health and the like) on the projects list. */
  "projects.internals": deliveryOrg,
  /** Reopen a closed sprint. */
  "sprints.reopen": superAdmin,
  /** Reword a checklist item that came from the template. */
  "templates.reword": superAdmin,
  /** See task history in Delivery. */
  "delivery.history": either(levels("SUPER_ADMIN", "ADMIN"), leadsAProject),
  /** Read retros. */
  "retros.view": deliveryOrg,
  /** Read the QMS view (internal evidence links). */
  "qms.view": deliveryOrg,
  /** See any project's staffing roster. */
  "resourcing.view": deliveryOrg,
  /** Change a staffing plan: anywhere, or for a PM on their own projects (checked against the membership by the caller). */
  "staffing.manage": either(superAdmin, leadsAProject),

  // ── Money ──
  /** Money on every project and client they can see, not only the projects they lead: the Sees money tick. */
  "money.seeAll": moneyTick,
  /** Give or take away the Sees money tick. An Admin power that stays off until Settings → Roles (§6). */
  "money.give": superAdmin,
  /** The competency multipliers in the CPI report. */
  "rates.competency": superAdmin,

  // ── Portfolio, presales, clients, lessons ──
  /** The Portfolio, its timeline and summary, their exports, and health warnings by email. */
  "portfolio.view": leadership,
  /** The presales pipeline and dashboard. */
  "presales.view": either(leadership, presalesTick),
  /** Deal values (estimated value, pipeline totals): with Sees money, or for those who work deals. */
  "presales.money": either(moneyTick, presalesTick),
  /** Add and work presales deals. */
  "presales.write": either(superAdmin, presalesTick),
  /** The client pages. */
  "clients.view": either(leadership, presalesTick),
  /** Add clients and keep their contacts and notes. */
  "clients.edit": either(superAdmin, presalesTick),
  /** Rename, merge and delete clients. */
  "clients.manage": superAdmin,
  /** The lessons library. */
  "lessons.view": deliveryOrg,

  // ── Personal pages and reminders ──
  /** My Work. */
  "myWork.view": either(levels("SUPER_ADMIN", "ADMIN"), leadsAProject),
  /** Act on My Work items (Done, Reschedule); without it, only Snooze. */
  "myWork.act": either(superAdmin, leadsAProject),
  /** The reminder list and its daily email. */
  "reminders.receive": either(levels("SUPER_ADMIN", "ADMIN"), leadsAProject),
  /** My Engagement, when their account is linked to a person. */
  "engagement.view": (s) => s.level !== "MANAGEMENT",
  /** My Engagement in the sidebar even before their account is linked, so the page can say who to ask. */
  "engagement.always": (s) => s.level === "GUEST" || (s.level === "PROJECT_USER" && !s.leadsProjects),
} satisfies Record<string, Rule>;

export type Capability = keyof typeof RULES;

type Who = AccessSubject | null | undefined;

/** May this person do this? Nobody may when there's no one signed in. */
export function can(who: Who, capability: Capability): boolean {
  return !!who && RULES[capability](who);
}

export const ALL_CAPABILITIES = Object.keys(RULES) as Capability[];

/**
 * Questions answered by the level alone, with the levels that may. For
 * accounts other than the signed-in user (a deal's owner, the person being
 * added to a project) and for database filters, where ticks and projects
 * aren't loaded. lib/access-core.test.ts checks these agree with RULES.
 */
export const LEVEL_ONLY = {
  "portfolio.view": ["SUPER_ADMIN", "ADMIN", "MANAGEMENT"],
  "projects.viewAll": ["SUPER_ADMIN", "ADMIN", "MANAGEMENT"],
  "users.manage": ["SUPER_ADMIN"],
  "users.assign": ["SUPER_ADMIN", "ADMIN"],
  "projects.pmCandidate": ["PROJECT_USER"],
} satisfies Partial<Record<Capability, PortalLevel[]>>;
export type LevelOnlyCapability = keyof typeof LEVEL_ONLY;

/** May an account at this level do this? Only for questions answered by level alone. */
export function canByLevel(who: { level: PortalLevel } | null | undefined, capability: LevelOnlyCapability): boolean {
  return !!who && (LEVEL_ONLY[capability] as readonly PortalLevel[]).includes(who.level);
}

/** The accounts that may, as a database filter ("everyone who gets health warnings"). */
export function usersWhoCan(capability: LevelOnlyCapability): Prisma.UserWhereInput {
  return { level: { in: [...LEVEL_ONLY[capability]] } };
}

/**
 * Access to an area of every project that comes from the level alone, without
 * a membership; null when it only comes through a membership. Management
 * never sees Decision Log and Action Items.
 */
export function allProjectsAccess(who: AccessSubject, module: ModuleName): AccessLevel | null {
  if (who.level === "SUPER_ADMIN") return "WRITE";
  // Without Sees money they read every area with money hidden (§4).
  const read: AccessLevel = moneyTick(who) ? "READ_FULL" : "READ_LIMITED";
  // Never WRITE through the normal path: changes go through performTpmOverride (lib/rbac.ts).
  if (who.level === "ADMIN") return read;
  if (who.level === "MANAGEMENT") return module === "DECISION_LOG" || module === "ACTION_ITEMS" ? "NONE" : read;
  return null;
}

/**
 * What the View all projects tick gives on every project: what Management
 * reads, so Read limited without Sees money and Read full with it. Null
 * without the tick. On their own projects, whichever is higher of this and
 * their membership applies.
 */
export function viewAllAccess(who: AccessSubject, module: ModuleName): AccessLevel | null {
  if (!viewAllTick(who)) return null;
  if (module === "DECISION_LOG" || module === "ACTION_ITEMS") return "NONE";
  return moneyTick(who) ? "READ_FULL" : "READ_LIMITED";
}

/**
 * Inside a project, Sees money turns Read limited (money and notes hidden)
 * into Read full on every area a membership gives (§5). A PM's membership
 * writes everything anyway.
 */
export function withMoney(who: AccessSubject, access: AccessLevel): AccessLevel {
  return access === "READ_LIMITED" && moneyTick(who) ? "READ_FULL" : access;
}
