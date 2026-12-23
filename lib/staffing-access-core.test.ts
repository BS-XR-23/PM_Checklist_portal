import { describe, it, expect } from "vitest";
import type { PortalLevel } from "@prisma/client";
import { planStaffingAccess, type AccessRow, type ExistingMembership } from "./staffing-access-core";
import { staffingPermissions } from "./rbac-core";
import { getsAccessFromStaffing } from "./user-rules";

const today = new Date(2026, 11, 16);
const user = (id: string, level: PortalLevel = "PROJECT_USER", isActive = true) => ({ id, level, isActive });
const row = (u: AccessRow["user"], roleKey: string | null, endDate: Date | null = null): AccessRow => ({ roleKey, endDate, user: u });
const level = (perms: { module: string; access: string }[], module: string) => perms.find((p) => p.module === module)?.access;
const membership = (over: Partial<ExistingMembership> & { userId: string }): ExistingMembership => ({
  id: `m-${over.userId}`,
  accessRole: "MEMBER",
  viaStaffing: true,
  accessCustomized: false,
  permissions: staffingPermissions([]),
  ...over,
});

describe("staffingPermissions", () => {
  it("reads what a lead needs, writes the given checklists, and hides money and the PM's own areas", () => {
    const p = staffingPermissions(["DEV_CHECKLIST"]);
    expect(level(p, "DASHBOARD")).toBe("READ_FULL");
    expect(level(p, "DELIVERY")).toBe("READ_FULL");
    expect(level(p, "RISK_REGISTER")).toBe("READ_FULL");
    expect(level(p, "UAT")).toBe("READ_FULL");
    expect(level(p, "PM_CHECKLIST")).toBe("READ_FULL");
    expect(level(p, "DEV_CHECKLIST")).toBe("WRITE");
    for (const m of ["MILESTONES", "PM_PLAN", "CR_LOG", "DECISION_LOG", "ACTION_ITEMS", "DEPENDENCIES"]) expect(level(p, m)).toBe("NONE");
  });

  it("never gives write outside the checklists", () => {
    expect(level(staffingPermissions(["MILESTONES"]), "MILESTONES")).toBe("NONE");
  });
});

describe("planStaffingAccess", () => {
  const owns = { TECH_LEAD: ["DEV_CHECKLIST" as const], QA_LEAD: ["DELIVERY_QA_CHECKLIST" as const] };

  it("gives a staffed Project user access, with write on the checklists their roles own", () => {
    const plan = planStaffingAccess([row(user("u1"), "TECH_LEAD"), row(user("u1"), "QA_LEAD")], [], owns, today);
    expect(plan.create).toHaveLength(1);
    expect(level(plan.create[0].permissions, "DEV_CHECKLIST")).toBe("WRITE");
    expect(level(plan.create[0].permissions, "DELIVERY_QA_CHECKLIST")).toBe("WRITE");
    expect(level(plan.create[0].permissions, "PM_CHECKLIST")).toBe("READ_FULL");
  });

  it("never gives Guests, the levels that see every project, archived accounts or people without one access", () => {
    const plan = planStaffingAccess(
      [row(user("pu"), "DELIVERY_MANAGER"), row(user("g", "GUEST"), "DEVELOPER"), row(user("m", "MANAGEMENT"), "DEVELOPER"), row(user("x", "PROJECT_USER", false), "DEVELOPER"), row(null, "DEVELOPER")],
      [],
      owns,
      today
    );
    expect(plan.create.map((c) => c.userId)).toEqual(["pu"]);
  });

  it("counts a row until its end date has passed, including one starting later", () => {
    const yesterday = new Date(2026, 11, 15);
    expect(planStaffingAccess([row(user("u1"), "DEVELOPER", today)], [], owns, today).create).toHaveLength(1);
    expect(planStaffingAccess([row(user("u1"), "DEVELOPER", yesterday)], [], owns, today).create).toHaveLength(0);
  });

  it("ends staffing access whose rows have all ended, and leaves access given by hand alone", () => {
    const ended = new Date(2026, 11, 1);
    const plan = planStaffingAccess(
      [row(user("u1"), "DEVELOPER", ended), row(user("u2"), "DEVELOPER", ended)],
      [membership({ userId: "u1" }), membership({ userId: "u2", viaStaffing: false })],
      owns,
      today
    );
    expect(plan.remove).toEqual(["m-u1"]);
    expect(plan.create).toHaveLength(0);
  });

  it("updates staffing access when roles change, unless it was changed by hand", () => {
    const rows = [row(user("u1"), "TECH_LEAD"), row(user("u2"), "TECH_LEAD")];
    const plan = planStaffingAccess(rows, [membership({ userId: "u1" }), membership({ userId: "u2", accessCustomized: true })], owns, today);
    expect(plan.update).toEqual([{ membershipId: "m-u1", permissions: staffingPermissions(["DEV_CHECKLIST"]) }]);
  });

  it("leaves the areas of someone made Tech Lead or PM alone, but still ends their access with the plan", () => {
    const rows = [row(user("u1"), "TECH_LEAD"), row(user("u2"), "TECH_LEAD", new Date(2026, 11, 1))];
    const plan = planStaffingAccess(rows, [membership({ userId: "u1", accessRole: "TECH_LEAD" }), membership({ userId: "u2", accessRole: "PM" })], owns, today);
    expect(plan.update).toEqual([]);
    expect(plan.remove).toEqual(["m-u2"]);
  });

  it("changes nothing when access already matches", () => {
    const plan = planStaffingAccess([row(user("u1"), "TECH_LEAD")], [membership({ userId: "u1", permissions: staffingPermissions(["DEV_CHECKLIST"]) })], owns, today);
    expect(plan).toEqual({ create: [], update: [], remove: [] });
  });
});

describe("staffing and the level", () => {
  it("only Project users get access from staffing", () => {
    const all: PortalLevel[] = ["SUPER_ADMIN", "ADMIN", "MANAGEMENT", "PROJECT_USER", "GUEST"];
    expect(all.filter(getsAccessFromStaffing)).toEqual(["PROJECT_USER"]);
  });
});
