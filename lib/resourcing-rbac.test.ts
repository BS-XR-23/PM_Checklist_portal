import { describe, it, expect } from "vitest";
import {
  canViewResourcing,
  canManagePersonRegistry,
  canViewPersonRegistry,
  canManageEngagementsOnProject,
} from "./resourcing-rbac";
import type { Role } from "@prisma/client";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

const ALL_ROLES: Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER", "CLIENT", "PM", "LIMITED", "TEAM_MEMBER"];

describe("canViewResourcing", () => {
  it("ADMIN, TPM, PROGRAM_MANAGER, PM can view; CLIENT, LIMITED cannot", () => {
    const expected: Record<Role, boolean> = {
      ADMIN: true,
      TPM: true,
      PM: true,
      PROGRAM_MANAGER: true,
      CLIENT: false,
      LIMITED: false,
      TEAM_MEMBER: false,
    };
    for (const role of ALL_ROLES) expect(canViewResourcing(asRole(role))).toBe(expected[role]);
  });
});

describe("canManagePersonRegistry", () => {
  it("only ADMIN can edit the canonical Person registry (rates, competencies, records)", () => {
    for (const role of ALL_ROLES) expect(canManagePersonRegistry(asRole(role))).toBe(role === "ADMIN");
  });
});

describe("canViewPersonRegistry", () => {
  it("ADMIN, TPM, PROGRAM_MANAGER, PM can view read-only; CLIENT, LIMITED cannot", () => {
    const expected: Record<Role, boolean> = {
      ADMIN: true,
      TPM: true,
      PROGRAM_MANAGER: true,
      PM: true,
      CLIENT: false,
      LIMITED: false,
      TEAM_MEMBER: false,
    };
    for (const role of ALL_ROLES) expect(canViewPersonRegistry(asRole(role))).toBe(expected[role]);
  });

  it("is a superset of canManagePersonRegistry — anyone who can edit can also view", () => {
    for (const role of ALL_ROLES) {
      if (canManagePersonRegistry(asRole(role))) expect(canViewPersonRegistry(asRole(role))).toBe(true);
    }
  });
});

describe("canManageEngagementsOnProject", () => {
  it("ADMIN and PM can assign engagements (PM further scoped to their own project at the call site); everyone else cannot", () => {
    const expected: Record<Role, boolean> = {
      ADMIN: true,
      PM: true,
      TPM: false,
      PROGRAM_MANAGER: false,
      CLIENT: false,
      LIMITED: false,
      TEAM_MEMBER: false,
    };
    for (const role of ALL_ROLES) expect(canManageEngagementsOnProject(asRole(role))).toBe(expected[role]);
  });
});
