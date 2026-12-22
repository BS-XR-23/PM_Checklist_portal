import type { AccessLevel, Role } from "@prisma/client";
import { can } from "@/lib/access-core";

// Who sees and who makes a project's reports. Reports are drafts the PM
// reviews before sending, so the client and guests don't see them here. A
// global PM counts only on projects where they're the PM (isProjectPm in
// lib/rbac.ts): staffed on another project as a Team member, they don't get
// its reports. Pure — tested in report-access.test.ts.

export function canViewReports(role: Role, isProjectPm: boolean): boolean {
  return can(role, "projects.viewAll") || (can(role, "projects.lead") && isProjectPm);
}

/** The project's PM (with write access to the PM checklist) and Super Admin. */
export function canGenerateReports(role: Role, isProjectPm: boolean, pmChecklistAccess: AccessLevel): boolean {
  return (can(role, "projects.writeAll") || (can(role, "projects.lead") && isProjectPm)) && pmChecklistAccess === "WRITE";
}
