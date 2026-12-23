import type { AccessLevel } from "@prisma/client";
import { can, type AccessSubject } from "@/lib/access-core";

// Who sees and who makes a project's reports. Reports are drafts the PM
// reviews before sending, so the client and guests don't see them here. A
// global PM counts only on projects where they're the PM (isProjectPm in
// lib/rbac.ts): staffed on another project as a Team member, they don't get
// its reports. Pure — tested in report-access.test.ts.

export function canViewReports(who: AccessSubject, isProjectPm: boolean): boolean {
  return can(who, "projects.viewAll") || (can(who, "projects.lead") && isProjectPm);
}

/** The project's PM (with write access to the PM checklist) and Super Admin. */
export function canGenerateReports(who: AccessSubject, isProjectPm: boolean, pmChecklistAccess: AccessLevel): boolean {
  return (can(who, "projects.writeAll") || (can(who, "projects.lead") && isProjectPm)) && pmChecklistAccess === "WRITE";
}
