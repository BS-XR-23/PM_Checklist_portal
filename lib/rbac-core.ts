// Pure authorization logic — no DB, no Next.js, no "server-only" marker, so
// this is safe to import from a plain Node test (lib/rbac.test.ts) as well
// as from lib/rbac.ts (which re-exports everything here for app code).
import type { Role, ModuleName, AccessLevel } from "@prisma/client";

const ACCESS_RANK: Record<AccessLevel, number> = {
  NONE: 0,
  READ_LIMITED: 1,
  READ_FULL: 2,
  WRITE: 3,
};

export function meetsLevel(actual: AccessLevel, min: AccessLevel): boolean {
  return ACCESS_RANK[actual] >= ACCESS_RANK[min];
}

export type MembershipLike = {
  role: Role;
  permissions: { module: ModuleName; access: AccessLevel }[];
} | null;

/** Coarse gate: does this user get into the project's route tree at all? */
export function computeProjectAccess(userRole: Role, membership: MembershipLike): boolean {
  // ADMIN/TPM/PROGRAM_MANAGER all read every project regardless of
  // membership — PROGRAM_MANAGER (Management) drills into projects
  // read-only, same blanket rule as TPM
  // (that table is organizational bookkeeping only, never consulted here).
  if (userRole === "ADMIN" || userRole === "TPM" || userRole === "PROGRAM_MANAGER") return true;
  // PM / TEAM_MEMBER / CLIENT / LIMITED: only via an explicit membership row
  return membership != null;
}

/** Fine-grained, per-module access. Absence of a permission row means NONE. */
export function computeModuleAccess(userRole: Role, membership: MembershipLike, module: ModuleName): AccessLevel {
  if (userRole === "ADMIN") return "WRITE";
  if (userRole === "TPM") return "READ_FULL"; // never WRITE through the normal path — see performTpmOverride
  // PROGRAM_MANAGER (Management): read-only drill-down into every project's
  // delivery modules, except Decision Log/Action Items — those stay off
  // limits, same exclusion as Activity (hardcoded elsewhere).
  if (userRole === "PROGRAM_MANAGER") return module === "DECISION_LOG" || module === "ACTION_ITEMS" ? "NONE" : "READ_FULL";

  if (!membership) return "NONE";
  // A project PM membership writes only while the person is still a PM
  // globally — demoting someone to Client/Guest must cut their write access
  // even if a membership row still says PM (it then grants only whatever
  // explicit per-module rows it has, normally none).
  if (membership.role === "PM") return userRole === "PM" ? "WRITE" : (membership.permissions.find((p) => p.module === module)?.access ?? "NONE");

  // TEAM_MEMBER / CLIENT / LIMITED: explicit per-module rows only, secure-by-default.
  const perm = membership.permissions.find((p) => p.module === module);
  return perm?.access ?? "NONE";
}

/** Default, locked-down permission set for a newly-created CLIENT membership. */
export const DEFAULT_CLIENT_PERMISSIONS: { module: ModuleName; access: AccessLevel }[] = [
  { module: "DASHBOARD", access: "READ_LIMITED" },
  { module: "PM_CHECKLIST", access: "READ_LIMITED" },
  { module: "DEVOPS_CHECKLIST", access: "READ_LIMITED" },
  { module: "DELIVERY_QA_CHECKLIST", access: "READ_LIMITED" },
  { module: "CREATIVE_XR_CHECKLIST", access: "READ_LIMITED" },
  { module: "MILESTONES", access: "READ_FULL" },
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
    description: "Same as a new Client's default: Dashboard/Checklists limited, Milestones full, everything else hidden.",
    permissions: DEFAULT_CLIENT_PERMISSIONS,
  },
  {
    key: "full-visibility",
    label: "Full Visibility (Read-Only)",
    description: "Read-only on every module — no write access anywhere.",
    permissions: ALL_MODULES.map((module) => ({ module, access: "READ_FULL" })),
  },
  {
    key: "no-access",
    label: "No Access",
    description: "Clears every module back to NONE — a clean reset before reconfiguring by hand.",
    permissions: ALL_MODULES.map((module) => ({ module, access: "NONE" as AccessLevel })),
  },
];
