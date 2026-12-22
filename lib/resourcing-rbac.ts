// Person/ProjectEngagement don't fit the ModuleName/AccessLevel system used
// by the per-project data modules, so resourcing asks lib/access-core.ts
// directly.
import type { Role } from "@prisma/client";
import { can } from "@/lib/access-core";

/** Can this role see the Person registry / any project's engagement roster at all? */
export function canViewResourcing(role: Role): boolean {
  return can(role, "resourcing.view");
}

/** Admin owns the canonical Person registry (name/title/contact/linked account, rates, competencies). */
export function canManagePersonRegistry(role: Role): boolean {
  return can(role, "people.manage");
}

/** Read-only access to the People registry (rate/competency numbers hidden) — a wider circle than who can edit it. */
export function canViewPersonRegistry(role: Role): boolean {
  return can(role, "people.view");
}

/** Admin anywhere; PM can assign EXISTING people to their own project only (checked by membership at the call site). */
export function canManageEngagementsOnProject(role: Role): boolean {
  return can(role, "staffing.manage");
}
