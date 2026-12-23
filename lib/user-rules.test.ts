import { describe, it, expect } from "vitest";
import {
  isValidEmail,
  normalizeEmail,
  accessRolesFor,
  accessRoleAfterLevelChange,
  ticksFor,
  ticksAfterLevelChange,
  ticksForNewAccount,
  ticksGivableBy,
  levelsGivableBy,
  mayChangeAccount,
  needsPersonLink,
  getsAccessFromStaffing,
  legacyRoleFor,
  legacyMembershipRole,
  levelFromText,
  suggestUserForPerson,
} from "./user-rules";

describe("email", () => {
  it("accepts ordinary addresses and normalizes them", () => {
    expect(isValidEmail("anika.tabassum@brainstation-23.com")).toBe(true);
    expect(normalizeEmail("  Ziad@BrainStation-23.com ")).toBe("ziad@brainstation-23.com");
  });

  it("refuses blanks and obvious typos", () => {
    for (const bad of ["", "   ", "ziad", "ziad@", "@bs23.com", "ziad@bs23", "zi ad@bs23.com"]) expect(isValidEmail(bad)).toBe(false);
    expect(() => normalizeEmail("ziad@bs23")).toThrow();
  });
});

describe("project roles and the level", () => {
  it("a Project user may hold any project role, a Guest only Viewer, the levels above none", () => {
    expect(accessRolesFor("PROJECT_USER")).toEqual(["PM", "TECH_LEAD", "MEMBER", "VIEWER"]);
    expect(accessRolesFor("GUEST")).toEqual(["VIEWER"]);
    for (const l of ["SUPER_ADMIN", "ADMIN", "MANAGEMENT"] as const) expect(accessRolesFor(l)).toEqual([]);
  });

  it("moving someone to Guest makes every project role a Viewer; other moves leave them alone", () => {
    expect(accessRoleAfterLevelChange("GUEST", "PM")).toBe("VIEWER");
    expect(accessRoleAfterLevelChange("GUEST", "TECH_LEAD")).toBe("VIEWER");
    expect(accessRoleAfterLevelChange("GUEST", "VIEWER")).toBeNull();
    expect(accessRoleAfterLevelChange("PROJECT_USER", "VIEWER")).toBeNull(); // promotion never raises a project role
    expect(accessRoleAfterLevelChange("ADMIN", "PM")).toBeNull(); // sees every project anyway
  });
});

describe("ticks", () => {
  it("only Project users have View all projects; Super Admins and Guests have no ticks to set", () => {
    expect(ticksFor("PROJECT_USER")).toEqual(["presalesAccess", "viewAllProjects", "seesMoney"]);
    expect(ticksFor("ADMIN")).toEqual(["presalesAccess", "seesMoney"]);
    expect(ticksFor("MANAGEMENT")).toEqual(["presalesAccess", "seesMoney"]);
    expect(ticksFor("SUPER_ADMIN")).toEqual([]);
    expect(ticksFor("GUEST")).toEqual([]);
  });

  it("only a Super Admin gives Sees money", () => {
    expect(ticksGivableBy("SUPER_ADMIN")).toEqual(["presalesAccess", "viewAllProjects", "seesMoney"]);
    expect(ticksGivableBy("ADMIN")).toEqual(["presalesAccess", "viewAllProjects"]);
    expect(ticksGivableBy("MANAGEMENT")).toEqual([]);
  });

  it("a level change gives that level's defaults; a new Project user keeps their other ticks but not money", () => {
    const all = { presalesAccess: true, viewAllProjects: true, seesMoney: true };
    expect(ticksAfterLevelChange("GUEST", all)).toEqual({ presalesAccess: false, viewAllProjects: false, seesMoney: false });
    expect(ticksAfterLevelChange("ADMIN", { presalesAccess: false, viewAllProjects: true, seesMoney: false })).toEqual({ presalesAccess: true, viewAllProjects: false, seesMoney: true });
    expect(ticksAfterLevelChange("MANAGEMENT", all)).toEqual({ presalesAccess: false, viewAllProjects: false, seesMoney: true });
    expect(ticksAfterLevelChange("PROJECT_USER", all)).toEqual({ presalesAccess: true, viewAllProjects: true, seesMoney: false });
  });

  it("a new account starts with its level's ticks", () => {
    expect(ticksForNewAccount("SUPER_ADMIN")).toEqual({ presalesAccess: true, viewAllProjects: false, seesMoney: true });
    expect(ticksForNewAccount("ADMIN")).toEqual({ presalesAccess: true, viewAllProjects: false, seesMoney: true });
    expect(ticksForNewAccount("MANAGEMENT")).toEqual({ presalesAccess: false, viewAllProjects: false, seesMoney: true });
    expect(ticksForNewAccount("PROJECT_USER")).toEqual({ presalesAccess: false, viewAllProjects: false, seesMoney: false });
    expect(ticksForNewAccount("PROJECT_USER", true)).toEqual({ presalesAccess: true, viewAllProjects: false, seesMoney: false });
    expect(ticksForNewAccount("GUEST", true)).toEqual({ presalesAccess: false, viewAllProjects: false, seesMoney: false });
  });
});

describe("who may change whom", () => {
  it("a Super Admin gives any level; an Admin only Project user and Guest; nobody else any", () => {
    expect(levelsGivableBy("SUPER_ADMIN")).toHaveLength(5);
    expect(levelsGivableBy("ADMIN")).toEqual(["PROJECT_USER", "GUEST"]);
    expect(levelsGivableBy("MANAGEMENT")).toEqual([]);
    expect(levelsGivableBy("PROJECT_USER")).toEqual([]);
  });

  it("nobody changes themselves, and an Admin never changes an Admin or Super Admin", () => {
    const sa = { id: "sa", level: "SUPER_ADMIN" as const };
    const admin = { id: "a", level: "ADMIN" as const };
    expect(mayChangeAccount(sa, { id: "x", level: "ADMIN" })).toBe(true);
    expect(mayChangeAccount(sa, sa)).toBe(false);
    expect(mayChangeAccount(admin, { id: "x", level: "PROJECT_USER" })).toBe(true);
    expect(mayChangeAccount(admin, { id: "x", level: "GUEST" })).toBe(true);
    expect(mayChangeAccount(admin, { id: "x", level: "ADMIN" })).toBe(false);
    expect(mayChangeAccount(admin, { id: "x", level: "SUPER_ADMIN" })).toBe(false);
    expect(mayChangeAccount(admin, { id: "x", level: "MANAGEMENT" })).toBe(false);
  });
});

describe("staff and guests", () => {
  it("everyone but a Guest should be in People; only Project users get access from staffing", () => {
    expect(needsPersonLink("PROJECT_USER")).toBe(true);
    expect(needsPersonLink("ADMIN")).toBe(true);
    expect(needsPersonLink("GUEST")).toBe(false);
    expect(getsAccessFromStaffing("PROJECT_USER")).toBe(true);
    expect(getsAccessFromStaffing("GUEST")).toBe(false);
    expect(getsAccessFromStaffing("MANAGEMENT")).toBe(false);
  });
});

describe("the old role written alongside", () => {
  it("mirrors step 2a's mapping, keeping a client a client", () => {
    expect(legacyRoleFor("SUPER_ADMIN", true, null)).toBe("ADMIN");
    expect(legacyRoleFor("ADMIN", true, null)).toBe("TPM");
    expect(legacyRoleFor("MANAGEMENT", false, null)).toBe("PROGRAM_MANAGER");
    expect(legacyRoleFor("PROJECT_USER", true, null)).toBe("PM");
    expect(legacyRoleFor("PROJECT_USER", false, "PM")).toBe("TEAM_MEMBER");
    expect(legacyRoleFor("GUEST", false, "CLIENT")).toBe("CLIENT");
    expect(legacyRoleFor("GUEST", false, "PM")).toBe("LIMITED");
    expect(legacyMembershipRole("PM", "TEAM_MEMBER")).toBe("PM");
    expect(legacyMembershipRole("TECH_LEAD", "PM")).toBe("TEAM_MEMBER");
    expect(legacyMembershipRole("VIEWER", "CLIENT")).toBe("CLIENT");
    expect(legacyMembershipRole("VIEWER", "TEAM_MEMBER")).toBe("LIMITED");
  });
});

describe("levelFromText", () => {
  it("reads level names and keys, and old role names", () => {
    expect(levelFromText("Project user")).toEqual({ level: "PROJECT_USER", presalesAccess: false });
    expect(levelFromText("guest")).toEqual({ level: "GUEST", presalesAccess: false });
    expect(levelFromText("Admin")).toEqual({ level: "ADMIN", presalesAccess: true });
    expect(levelFromText("super-admin")).toEqual({ level: "SUPER_ADMIN", presalesAccess: true });
    expect(levelFromText("PM")).toEqual({ level: "PROJECT_USER", presalesAccess: true });
    expect(levelFromText("Team member")).toEqual({ level: "PROJECT_USER", presalesAccess: false });
    expect(levelFromText("Program Manager")).toEqual({ level: "MANAGEMENT", presalesAccess: false });
    expect(levelFromText("Client")).toEqual({ level: "GUEST", presalesAccess: false });
    expect(levelFromText("Owner")).toBeNull();
  });
});

describe("suggestUserForPerson", () => {
  const users = [
    { id: "1", name: "Ezaz", email: "ezazul.haque@brainstation-23.com" },
    { id: "2", name: "Md. Nahidul Islam", email: "nahidul.bs23@gmail.com" },
    { id: "3", name: "Nahid", email: "nahidul.islam@brainstation-23.com" },
    { id: "4", name: "Sam", email: "sam1@x.com" },
    { id: "5", name: "Sam", email: "sam2@x.com" },
  ];

  it("email beats name; a unique name match is the fallback", () => {
    expect(suggestUserForPerson({ name: "Md. Ezazul Haque", email: "Ezazul.Haque@brainstation-23.com" }, users)).toEqual({ user: users[0], by: "email" });
    expect(suggestUserForPerson({ name: "Md. Nahidul Islam", email: "nahidul.islam@brainstation-23.com" }, users)).toEqual({ user: users[2], by: "email" });
    expect(suggestUserForPerson({ name: " md. nahidul islam ", email: null }, users)).toEqual({ user: users[1], by: "name" });
  });

  it("no match, or an ambiguous name, suggests nothing", () => {
    expect(suggestUserForPerson({ name: "Akif Zaman", email: "akif@bs23.com" }, users)).toBeNull();
    expect(suggestUserForPerson({ name: "Sam", email: null }, users)).toBeNull();
  });
});
