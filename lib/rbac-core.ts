// Pure authorization logic — no DB, no Next.js, no "server-only" marker, so
// this is safe to import from a plain Node test (lib/rbac.test.ts) as well
// as from lib/rbac.ts (which re-exports everything here for app code).
import type { ModuleName, AccessLevel, ProjectAccessRole } from "@prisma/client";
import { allProjectsAccess, can, viewAllAccess, withMoney, type AccessSubject } from "@/lib/access-core";

const ACCESS_RANK: Record<AccessLevel, number> = {
  NONE: 0,
  READ_LIMITED: 1,
  READ_FULL: 2,
  WRITE: 3,
};

export function meetsLevel(actual: AccessLevel, min: AccessLevel): boolean {
  return ACCESS_RANK[actual] >= ACCESS_RANK[min];
}

/**
 * The contract value and its payments belong to Milestones & Payments, so
 * every other place that shows them (the Dashboard's money card, the CR
 * Log's contract figure, the closing report) needs Read full there too.
 * Read full on the Dashboard, PM Plan or CR Log alone isn't enough: a Tech
 * Lead has those and sees the budget and CR rates, not the contract
 * (decision 5, docs/USER_ACCESS_PLAN.md §11).
 */
export function seesContractMoney(milestonesAccess: AccessLevel): boolean {
  return meetsLevel(milestonesAccess, "READ_FULL");
}

export type MembershipLike = {
  accessRole: ProjectAccessRole;
  permissions: { module: ModuleName; access: AccessLevel }[];
} | null;

/** Coarse gate: does this user get into the project's route tree at all? */
export function computeProjectAccess(who: AccessSubject, membership: MembershipLike): boolean {
  // Super Admin, Admin and Management read every project regardless of
  // membership, and so does a Project user with View all projects; everyone
  // else only through an explicit membership row.
  return can(who, "projects.readAll") || membership != null;
}

/** Fine-grained, per-module access. Absence of a permission row means NONE. */
export function computeModuleAccess(who: AccessSubject, membership: MembershipLike, module: ModuleName): AccessLevel {
  // Super Admin writes, Admin and Management read every project (lib/access-core.ts).
  const blanket = allProjectsAccess(who, module);
  if (blanket) return blanket;

  // View all projects: Read limited nearly everywhere (Read full with Sees
  // money), or more on their own projects. Sees money lifts Read limited.
  const viewAll = viewAllAccess(who, module);
  const own = withMoney(who, membershipAccess(who, membership, module));
  return viewAll && ACCESS_RANK[viewAll] > ACCESS_RANK[own] ? viewAll : own;
}

function membershipAccess(who: AccessSubject, membership: MembershipLike, module: ModuleName): AccessLevel {
  if (!membership) return "NONE";
  const row = membership.permissions.find((p) => p.module === module)?.access ?? "NONE";
  // A PM membership writes only while the person can be a PM: moving someone
  // to Guest must cut their write access even if a membership still says PM
  // (it then grants only whatever explicit per-module rows it has).
  if (membership.accessRole === "PM" && can(who, "projects.pmCandidate")) return "WRITE";
  // Guests only read (docs/USER_ACCESS_PLAN.md decision 3), whatever a row says.
  if ((membership.accessRole === "VIEWER" || !can(who, "internal.read")) && row === "WRITE") return "READ_FULL";
  // Members and Tech Leads: explicit per-module rows only, secure-by-default.
  return row;
}

/**
 * Default, locked-down permission set for a newly-created CLIENT membership.
 * Milestones are Read limited (decision 6, docs/USER_ACCESS_PLAN.md §11):
 * the client sees dates, status and sign-off, never the payment amounts,
 * invoice status or payment notes.
 */
export const DEFAULT_CLIENT_PERMISSIONS: { module: ModuleName; access: AccessLevel }[] = [
  { module: "DASHBOARD", access: "READ_LIMITED" },
  { module: "PM_CHECKLIST", access: "READ_LIMITED" },
  { module: "DEVOPS_CHECKLIST", access: "READ_LIMITED" },
  { module: "DELIVERY_QA_CHECKLIST", access: "READ_LIMITED" },
  { module: "CREATIVE_XR_CHECKLIST", access: "READ_LIMITED" },
  { module: "MILESTONES", access: "READ_LIMITED" },
  { module: "RISK_REGISTER", access: "NONE" },
  { module: "CR_LOG", access: "NONE" },
  { module: "PM_PLAN", access: "NONE" },
  { module: "DECISION_LOG", access: "NONE" },
  { module: "ACTION_ITEMS", access: "NONE" },
  { module: "DELIVERY", access: "NONE" },
  { module: "DEPENDENCIES", access: "NONE" },
  { module: "DEV_CHECKLIST", access: "READ_LIMITED" },
  { module: "RELEASE", access: "READ_LIMITED" },
  { module: "UAT", access: "READ_LIMITED" },
];

export const ALL_MODULES: ModuleName[] = [
  "DASHBOARD",
  "PM_CHECKLIST",
  "DEVOPS_CHECKLIST",
  "DELIVERY_QA_CHECKLIST",
  "CREATIVE_XR_CHECKLIST",
  "MILESTONES",
  "RISK_REGISTER",
  "CR_LOG",
  "PM_PLAN",
  "DECISION_LOG",
  "ACTION_ITEMS",
  "DELIVERY",
  "DEPENDENCIES",
  "DEV_CHECKLIST",
  "RELEASE",
  "UAT",
];

/**
 * Default permission set seeded for a newly-created LIMITED (Guest)
 * membership — READ_LIMITED across every per-module grid slot. Unlike
 * CLIENT (locked down by default), Guest starts with baseline visibility and
 * is narrowed from there.
 */
export const DEFAULT_LIMITED_PERMISSIONS: { module: ModuleName; access: AccessLevel }[] = ALL_MODULES.map((module) => ({ module, access: "READ_LIMITED" }));

/** The checklist modules: the only modules a staffing role's write access can cover. */
export const CHECKLIST_MODULES: ModuleName[] = ["PM_CHECKLIST", "DELIVERY_QA_CHECKLIST", "DEVOPS_CHECKLIST", "CREATIVE_XR_CHECKLIST", "DEV_CHECKLIST"];

// What a lead needs to follow a project: dashboard, delivery, checklists,
// risks, releases and UAT. No money (Milestones & Payments), PM Plan, change
// requests, dependencies, decisions or action items.
const STAFFING_READ_MODULES: ModuleName[] = ["DASHBOARD", "DELIVERY", ...CHECKLIST_MODULES, "RISK_REGISTER", "RELEASE", "UAT"];

/**
 * The module access a staffing-plan membership gets (lib/staffing-access.ts):
 * Read Full on what a lead needs, Write on the checklists their roles own
 * items in, nothing elsewhere.
 */
export function staffingPermissions(writeChecklists: ModuleName[]): { module: ModuleName; access: AccessLevel }[] {
  const write = new Set(writeChecklists.filter((m) => CHECKLIST_MODULES.includes(m)));
  return ALL_MODULES.map((module) => ({
    module,
    access: write.has(module) ? "WRITE" : STAFFING_READ_MODULES.includes(module) ? "READ_FULL" : "NONE",
  }));
}

/**
 * A Tech Lead's starting areas (docs/USER_ACCESS_PLAN.md §5): writes what
 * builds and ships the product; reads the PM Plan (with its budget) and
 * the CR Log (with rates) in full (decision 5); reads the PM checklist,
 * Decision Log and Milestones without money (Read limited), so never the
 * contract value or payments (see seesContractMoney).
 */
export const TECH_LEAD_PERMISSIONS: { module: ModuleName; access: AccessLevel }[] = ALL_MODULES.map((module) => ({
  module,
  access: (["DASHBOARD", "PM_PLAN", "CR_LOG"] as ModuleName[]).includes(module)
    ? "READ_FULL"
    : (["PM_CHECKLIST", "DECISION_LOG", "MILESTONES"] as ModuleName[]).includes(module)
      ? "READ_LIMITED"
      : "WRITE",
}));

/** How a new Viewer starts: locked down like a client, or Read limited everywhere like a guest. */
export type ViewerStart = "standard-client" | "read-limited";

/** The per-area rows a membership starts with for its project role. A PM needs none: a PM membership writes everything. */
export function startingPermissions(accessRole: ProjectAccessRole, viewerStart: ViewerStart = "standard-client"): { module: ModuleName; access: AccessLevel }[] {
  switch (accessRole) {
    case "PM":
      return [];
    case "TECH_LEAD":
      return TECH_LEAD_PERMISSIONS;
    case "MEMBER":
      return staffingPermissions([]);
    case "VIEWER":
      return viewerStart === "read-limited" ? DEFAULT_LIMITED_PERMISSIONS : DEFAULT_CLIENT_PERMISSIONS;
  }
}

export type AccessPreset = {
  key: string;
  label: string;
  description: string;
  permissions: { module: ModuleName; access: AccessLevel }[];
};

/**
 * One-click starting points for a Client/Guest/Team member's module grid on
 * the Team tab — still freely editable per-module afterward, this just
 * saves setting every dropdown by hand for the common cases.
 */
export const ACCESS_PRESETS: AccessPreset[] = [
  {
    key: "standard-client",
    label: "Standard Client",
    description: "Same as a new Client's default: Dashboard, Checklists and Milestones limited (dates, status and sign-off, no payments), everything else hidden.",
    permissions: DEFAULT_CLIENT_PERMISSIONS,
  },
  {
    key: "full-visibility",
    label: "Full Visibility (Read-Only)",
    description: "Read-only on every module — no write access anywhere.",
    permissions: ALL_MODULES.map((module) => ({ module, access: "READ_FULL" })),
  },
  {
    key: "tech-lead",
    label: "Tech Lead",
    description: "A Tech Lead's default: writes delivery, the technical checklists, releases, UAT, dependencies, risks and action items; reads the PM Plan (with budget) and CR Log (with rates) in full; reads the PM checklist, decisions and milestones without money.",
    permissions: TECH_LEAD_PERMISSIONS,
  },
  {
    key: "no-access",
    label: "No Access",
    description: "Clears every module back to NONE — a clean reset before reconfiguring by hand.",
    permissions: ALL_MODULES.map((module) => ({ module, access: "NONE" as AccessLevel })),
  },
];
