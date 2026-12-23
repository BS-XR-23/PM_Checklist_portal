// Pure rules shared by the Portal accounts and People admin pages, their
// server actions and the Team tab: what counts as an email, which project
// roles each portal level may hold, who may change whose level and ticks,
// who needs a People record, and which portal account a People record most
// likely belongs to (docs/USER_ACCESS_PLAN.md §4, §5, §7).

import type { PortalLevel, ProjectAccessRole, Role } from "@prisma/client";
import { UserError } from "@/lib/user-error";
import { LEVEL_LABELS } from "@/lib/constants";

/** Deliberately loose — one @, something on each side, a dot in the domain, no spaces. */
export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** Trimmed, lowercased email, or an error saying what's wrong with it. */
export function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (!isValidEmail(email)) throw new UserError(`"${value.trim()}" isn't a valid email address.`);
  return email;
}

/** Highest first, as the screens list them. */
export const ALL_LEVELS: PortalLevel[] = ["SUPER_ADMIN", "ADMIN", "MANAGEMENT", "PROJECT_USER", "GUEST"];
export const ALL_ACCESS_ROLES: ProjectAccessRole[] = ["PM", "TECH_LEAD", "MEMBER", "VIEWER"];

/**
 * The project roles an account at this level may hold. Super Admin, Admin
 * and Management see every project from their level and take no
 * memberships; a Guest is only ever a Viewer (guests only read).
 */
export function accessRolesFor(level: PortalLevel): ProjectAccessRole[] {
  return level === "PROJECT_USER" ? ALL_ACCESS_ROLES : level === "GUEST" ? ["VIEWER"] : [];
}

export function accessRoleAllowed(level: PortalLevel, accessRole: ProjectAccessRole): boolean {
  return accessRolesFor(level).includes(accessRole);
}

/**
 * The project role a membership must become after its person moves to
 * `nextLevel`, or null when it can stay. Moving someone to Guest makes every
 * membership a Viewer; levels that see every project leave them alone.
 */
export function accessRoleAfterLevelChange(nextLevel: PortalLevel, accessRole: ProjectAccessRole): ProjectAccessRole | null {
  if (accessRolesFor(nextLevel).length === 0) return null;
  return accessRoleAllowed(nextLevel, accessRole) ? null : "VIEWER";
}

export type Tick = "presalesAccess" | "viewAllProjects" | "seesMoney";
export type Ticks = Record<Tick, boolean>;
export const ALL_TICKS: Tick[] = ["presalesAccess", "viewAllProjects", "seesMoney"];

/**
 * The ticks that can be set by hand at a level. A Super Admin has Presales &
 * clients and Sees money fixed on; View all projects only means something for
 * a Project user (the levels above see every project already); a Guest has
 * none.
 */
export function ticksFor(level: PortalLevel): Tick[] {
  if (level === "PROJECT_USER") return ["presalesAccess", "viewAllProjects", "seesMoney"];
  if (level === "ADMIN" || level === "MANAGEMENT") return ["presalesAccess", "seesMoney"];
  return [];
}

/**
 * The ticks this person may set on someone else. Sees money stays with a
 * Super Admin: giving it is an Admin power that's off until Settings → Roles
 * (docs/USER_ACCESS_PLAN.md §6).
 */
export function ticksGivableBy(actorLevel: PortalLevel): Tick[] {
  if (actorLevel === "SUPER_ADMIN") return ALL_TICKS;
  if (actorLevel === "ADMIN") return ["presalesAccess", "viewAllProjects"];
  return [];
}

/**
 * The ticks after a level change: each level's defaults (§4: Admins get
 * Presales & clients and money, Management gets money), except that someone
 * made a Project user keeps Presales & clients and View all projects but not
 * money, which a Super Admin gives on purpose. A Guest has none.
 */
export function ticksAfterLevelChange(nextLevel: PortalLevel, current: Ticks): Ticks {
  switch (nextLevel) {
    case "SUPER_ADMIN":
    case "ADMIN":
      return { presalesAccess: true, viewAllProjects: false, seesMoney: true };
    case "MANAGEMENT":
      return { presalesAccess: false, viewAllProjects: false, seesMoney: true };
    case "PROJECT_USER":
      return { ...current, seesMoney: false };
    case "GUEST":
      return { presalesAccess: false, viewAllProjects: false, seesMoney: false };
  }
}

/** The ticks a new account at this level starts with. */
export function ticksForNewAccount(level: PortalLevel, presalesAccess = false): Ticks {
  const defaults = ticksAfterLevelChange(level, { presalesAccess, viewAllProjects: false, seesMoney: false });
  return level === "PROJECT_USER" ? { ...defaults, presalesAccess } : defaults;
}

/** The levels this person may give: a Super Admin any; an Admin only Project user and Guest (§7). */
export function levelsGivableBy(actorLevel: PortalLevel): PortalLevel[] {
  if (actorLevel === "SUPER_ADMIN") return ALL_LEVELS;
  if (actorLevel === "ADMIN") return ["PROJECT_USER", "GUEST"];
  return [];
}

/**
 * May this person change that account's level and ticks? Nobody changes their
 * own; an Admin only changes Project users and Guests, so never another
 * Admin or a Super Admin.
 */
export function mayChangeAccount(actor: { id: string; level: PortalLevel }, target: { id: string; level: PortalLevel }): boolean {
  return actor.id !== target.id && levelsGivableBy(actor.level).includes(target.level);
}

/** Staff own items and get staffed, so they should have a People record; guests don't need one. */
export function needsPersonLink(level: PortalLevel): boolean {
  return level !== "GUEST";
}

/** Accounts that get a project from being on its staffing plan. Guests are outside people: their access is only ever given by hand. */
export function getsAccessFromStaffing(level: PortalLevel): boolean {
  return level === "PROJECT_USER";
}

/**
 * The old global role written alongside the level for one release (it's
 * read by nothing that decides access, only shown in the audit log). A Guest
 * who was a Client stays one, since Microsoft sign-in still refuses Client accounts.
 */
export function legacyRoleFor(level: PortalLevel, presalesAccess: boolean, previous: Role | null): Role {
  switch (level) {
    case "SUPER_ADMIN":
      return "ADMIN";
    case "ADMIN":
      return "TPM";
    case "MANAGEMENT":
      return "PROGRAM_MANAGER";
    case "PROJECT_USER":
      return presalesAccess ? "PM" : "TEAM_MEMBER";
    case "GUEST":
      return previous === "CLIENT" ? "CLIENT" : "LIMITED";
  }
}

/** The old membership role written alongside the project role for one release. */
export function legacyMembershipRole(accessRole: ProjectAccessRole, userRole: Role): Role {
  if (accessRole === "PM") return "PM";
  if (accessRole === "VIEWER") return userRole === "CLIENT" ? "CLIENT" : "LIMITED";
  return "TEAM_MEMBER";
}

const levelKey = (text: string) => text.trim().toUpperCase().replace(/[\s-]+/g, "_");

// What a "Role" cell in an accounts import may say: a level's name or key, or
// an old role's name or key (a PM gets Presales & clients, as in step 2a).
const LEVEL_TEXT = new Map<string, { level: PortalLevel; presalesAccess: boolean }>([
  ...ALL_LEVELS.map((l) => [levelKey(LEVEL_LABELS[l]), { level: l, presalesAccess: l === "SUPER_ADMIN" || l === "ADMIN" }] as const),
  ...ALL_LEVELS.map((l) => [l, { level: l, presalesAccess: l === "SUPER_ADMIN" || l === "ADMIN" }] as const),
  ["TPM", { level: "ADMIN", presalesAccess: true }],
  ["PROGRAM_MANAGER", { level: "MANAGEMENT", presalesAccess: false }],
  ["PM", { level: "PROJECT_USER", presalesAccess: true }],
  ["TEAM_MEMBER", { level: "PROJECT_USER", presalesAccess: false }],
  ["CLIENT", { level: "GUEST", presalesAccess: false }],
  ["LIMITED", { level: "GUEST", presalesAccess: false }],
]);

/** The level (and Presales & clients tick) a typed level or old role name means, or null when it isn't one. */
export function levelFromText(text: string): { level: PortalLevel; presalesAccess: boolean } | null {
  return LEVEL_TEXT.get(levelKey(text)) ?? null;
}

type UserLike = { id: string; name: string; email: string };

/**
 * The unlinked portal account a People record most likely belongs to: the
 * one with the same email, else the only one with the same name. Null when
 * there's no match or the name is ambiguous — a suggestion, never applied
 * automatically.
 */
export function suggestUserForPerson<U extends UserLike>(person: { name: string; email: string | null }, unlinkedUsers: U[]): { user: U; by: "email" | "name" } | null {
  const norm = (s: string | null) => (s ?? "").trim().toLowerCase();
  if (person.email) {
    const byEmail = unlinkedUsers.find((u) => norm(u.email) === norm(person.email));
    if (byEmail) return { user: byEmail, by: "email" };
  }
  const byName = unlinkedUsers.filter((u) => norm(u.name) === norm(person.name));
  return byName.length === 1 ? { user: byName[0], by: "name" } : null;
}
