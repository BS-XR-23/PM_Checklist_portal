import { describe, expect, it } from "vitest";
import type { ModuleName, Role } from "@prisma/client";
import { ALL_CAPABILITIES, allProjectsAccess, can, rolesWith, type Capability } from "./access-core";
import { ALL_MODULES } from "./rbac-core";

// What each role could do before the "can" questions existed, written per
// role (the rules are written per question) so a slip in either shows here.
// Changing what a role may do means changing both, on purpose.
const TODAY: Record<Role, Capability[]> = {
  ADMIN: ALL_CAPABILITIES.filter((c) => c !== "projects.lead" && c !== "engagement.always"),
  TPM: [
    "users.view", "people.view", "internal.read", "projects.viewAll", "projects.oversee", "projects.override", "projects.viewTeam",
    "projects.internals", "delivery.history", "retros.view", "qms.view", "resourcing.view", "money.seeAll", "portfolio.view",
    "presales.view", "presales.write", "clients.view", "clients.edit", "lessons.view", "myWork.view", "reminders.receive", "engagement.view",
  ],
  PROGRAM_MANAGER: [
    "people.view", "internal.read", "projects.viewAll", "projects.viewTeam", "projects.internals", "retros.view", "qms.view",
    "resourcing.view", "money.seeAll", "portfolio.view", "presales.view", "clients.view", "lessons.view",
  ],
  PM: [
    "users.view", "people.view", "internal.read", "projects.lead", "projects.internals", "delivery.history", "retros.view", "qms.view",
    "resourcing.view", "staffing.manage", "presales.view", "presales.write", "clients.view", "clients.edit", "lessons.view",
    "myWork.view", "myWork.act", "reminders.receive", "engagement.view",
  ],
  TEAM_MEMBER: ["internal.read", "engagement.view", "engagement.always"],
  CLIENT: ["engagement.view"],
  LIMITED: ["engagement.view", "engagement.always"],
};
const ROLES = Object.keys(TODAY) as Role[];

describe("can", () => {
  it.each(ROLES)("gives %s exactly what it had", (role) => {
    expect(ALL_CAPABILITIES.filter((c) => can(role, c)).sort()).toEqual([...TODAY[role]].sort());
  });

  it("takes a role or anything with one, and refuses when nobody is signed in", () => {
    expect(can({ role: "PM" }, "presales.write")).toBe(true);
    expect(can(null, "internal.read")).toBe(false);
    expect(can(undefined, "engagement.view")).toBe(false);
  });

  it("lists the roles for database queries", () => {
    expect(rolesWith("portfolio.view")).toEqual(["ADMIN", "TPM", "PROGRAM_MANAGER"]);
    expect(rolesWith("projects.lead")).toEqual(["PM"]);
    // A copy: changing it can't change the rules.
    rolesWith("projects.lead").push("CLIENT");
    expect(can("CLIENT", "projects.lead")).toBe(false);
  });
});

describe("allProjectsAccess", () => {
  const access = (role: Role) => Object.fromEntries(ALL_MODULES.map((m) => [m, allProjectsAccess(role, m)])) as Record<ModuleName, unknown>;

  it("lets Super Admin write and Admin read every area of every project", () => {
    expect(new Set(Object.values(access("ADMIN")))).toEqual(new Set(["WRITE"]));
    expect(new Set(Object.values(access("TPM")))).toEqual(new Set(["READ_FULL"]));
  });

  it("lets Management read every area except Decision Log and Action Items", () => {
    const m = access("PROGRAM_MANAGER");
    expect(m.DECISION_LOG).toBe("NONE");
    expect(m.ACTION_ITEMS).toBe("NONE");
    expect(ALL_MODULES.filter((x) => m[x] === "READ_FULL")).toHaveLength(ALL_MODULES.length - 2);
  });

  it("gives everyone else nothing without a membership", () => {
    for (const role of ["PM", "TEAM_MEMBER", "CLIENT", "LIMITED"] as const) {
      expect(new Set(Object.values(access(role)))).toEqual(new Set([null]));
    }
  });
});
