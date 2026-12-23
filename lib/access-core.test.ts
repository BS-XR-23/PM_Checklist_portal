import { describe, expect, it } from "vitest";
import type { ModuleName, PortalLevel, Role } from "@prisma/client";
import {
  ALL_CAPABILITIES,
  LEVEL_ONLY,
  allProjectsAccess,
  can,
  canByLevel,
  subjectFromOldRole,
  usersWhoCan,
  type AccessSubject,
  type Capability,
  type LevelOnlyCapability,
} from "./access-core";
import { ALL_MODULES } from "./rbac-core";

// What each old role could do, applied to what it became in step 2a, written
// per role (the rules are written per question) so a slip in either shows
// here. Changing what someone may do means changing both, on purpose.
// Compared with step 1, a Project user can now be made a project's PM
// ("projects.pmCandidate"), and a former Client sees My Engagement before
// their account is linked, like every Guest.
const TODAY: Record<Role, Capability[]> = {
  ADMIN: ALL_CAPABILITIES.filter((c) => c !== "projects.lead" && c !== "projects.pmCandidate" && c !== "engagement.always"),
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
    "users.view", "people.view", "internal.read", "projects.lead", "projects.pmCandidate", "projects.internals", "delivery.history",
    "retros.view", "qms.view", "resourcing.view", "staffing.manage", "presales.view", "presales.write", "clients.view", "clients.edit",
    "lessons.view", "myWork.view", "myWork.act", "reminders.receive", "engagement.view",
  ],
  TEAM_MEMBER: ["internal.read", "projects.pmCandidate", "engagement.view", "engagement.always"],
  CLIENT: ["engagement.view", "engagement.always"],
  LIMITED: ["engagement.view", "engagement.always"],
};
const ROLES = Object.keys(TODAY) as Role[];
const LEVELS: PortalLevel[] = ["SUPER_ADMIN", "ADMIN", "MANAGEMENT", "PROJECT_USER", "GUEST"];
const allowed = (s: AccessSubject) => ALL_CAPABILITIES.filter((c) => can(s, c)).sort();

describe("can", () => {
  it.each(ROLES)("gives a former %s what they had", (role) => {
    expect(allowed(subjectFromOldRole(role))).toEqual([...TODAY[role]].sort());
  });

  it("gives the pages PMs work from only to someone who is PM on a project", () => {
    const notYet = subjectFromOldRole("PM", false);
    for (const c of ["projects.lead", "users.view", "lessons.view", "myWork.view", "reminders.receive", "staffing.manage", "qms.view"] as const) {
      expect(can(notYet, c)).toBe(false);
    }
    // The tick still gives presales and clients, and they can still be made a PM.
    expect(allowed(notYet)).toEqual(["clients.edit", "clients.view", "engagement.always", "engagement.view", "internal.read", "presales.view", "presales.write", "projects.pmCandidate"]);
  });

  it("gives presales and clients by the tick, not by level", () => {
    const ba: AccessSubject = { level: "PROJECT_USER", presalesAccess: true, leadsProjects: false };
    expect(["presales.view", "presales.write", "clients.view", "clients.edit"].every((c) => can(ba, c as Capability))).toBe(true);
    const admin: AccessSubject = { level: "ADMIN", presalesAccess: false, leadsProjects: false };
    expect(can(admin, "presales.view")).toBe(true);
    expect(can(admin, "presales.write")).toBe(false);
  });

  it("never lets a Guest lead or read internal material, whatever the flags say", () => {
    const g: AccessSubject = { level: "GUEST", presalesAccess: false, leadsProjects: true };
    expect(can(g, "projects.lead")).toBe(false);
    expect(can(g, "internal.read")).toBe(false);
  });

  it("refuses when nobody is signed in", () => {
    expect(can(null, "internal.read")).toBe(false);
    expect(can(undefined, "engagement.view")).toBe(false);
  });
});

describe("level-only questions", () => {
  it("agree with can() for every level, whatever the ticks", () => {
    for (const cap of Object.keys(LEVEL_ONLY) as LevelOnlyCapability[]) {
      for (const level of LEVELS) {
        for (const presalesAccess of [true, false]) {
          for (const leadsProjects of [true, false]) {
            expect([cap, level, can({ level, presalesAccess, leadsProjects }, cap)]).toEqual([cap, level, canByLevel({ level }, cap)]);
          }
        }
      }
    }
  });

  it("make database filters on the level", () => {
    expect(usersWhoCan("portfolio.view")).toEqual({ level: { in: ["SUPER_ADMIN", "ADMIN", "MANAGEMENT"] } });
    expect(usersWhoCan("users.manage")).toEqual({ level: { in: ["SUPER_ADMIN"] } });
  });
});

describe("subjectFromOldRole", () => {
  it("maps each old role as the migration does", () => {
    expect(ROLES.map((r) => [r, subjectFromOldRole(r).level, subjectFromOldRole(r).presalesAccess])).toEqual([
      ["ADMIN", "SUPER_ADMIN", true],
      ["TPM", "ADMIN", true],
      ["PROGRAM_MANAGER", "MANAGEMENT", false],
      ["PM", "PROJECT_USER", true],
      ["TEAM_MEMBER", "PROJECT_USER", false],
      ["CLIENT", "GUEST", false],
      ["LIMITED", "GUEST", false],
    ]);
  });
});

describe("allProjectsAccess", () => {
  const access = (role: Role) => Object.fromEntries(ALL_MODULES.map((m) => [m, allProjectsAccess(subjectFromOldRole(role), m)])) as Record<ModuleName, unknown>;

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

  it("gives Project users and Guests nothing without a membership", () => {
    for (const role of ["PM", "TEAM_MEMBER", "CLIENT", "LIMITED"] as const) {
      expect(new Set(Object.values(access(role)))).toEqual(new Set([null]));
    }
  });
});
