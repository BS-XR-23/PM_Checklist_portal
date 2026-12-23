// Person/ProjectEngagement don't fit the ModuleName/AccessLevel system used
// by the per-project data modules, so resourcing asks lib/access-core.ts
// directly.

import { can, type AccessSubject } from "@/lib/access-core";

/** Can this role see the Person registry / any project's engagement roster at all? */
export function canViewResourcing(who: AccessSubject): boolean {
  return can(who, "resourcing.view");
}

/** Admin owns the canonical Person registry (name/title/contact/linked account, rates, competencies). */
export function canManagePersonRegistry(who: AccessSubject): boolean {
  return can(who, "people.manage");
}

/** Read-only access to the People registry (rate/competency numbers hidden) — a wider circle than who can edit it. */
export function canViewPersonRegistry(who: AccessSubject): boolean {
  return can(who, "people.view");
}

/** Admin anywhere; PM can assign EXISTING people to their own project only (checked by membership at the call site). */
export function canManageEngagementsOnProject(who: AccessSubject): boolean {
  return can(who, "staffing.manage");
}
