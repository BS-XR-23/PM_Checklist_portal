import type { AccessLevel, Role } from "@prisma/client";

// Who sees and who makes a project's status reports. Reports are drafts the
// PM reviews before sending, so the client and guests don't see them here.
// Pure — tested in report-access.test.ts.

export function canViewReports(role: Role): boolean {
  return role === "ADMIN" || role === "TPM" || role === "PROGRAM_MANAGER" || role === "PM";
}

/** The PM (with write access to the PM checklist) and Super Admin. */
export function canGenerateReports(role: Role, pmChecklistAccess: AccessLevel): boolean {
  return (role === "ADMIN" || role === "PM") && pmChecklistAccess === "WRITE";
}
