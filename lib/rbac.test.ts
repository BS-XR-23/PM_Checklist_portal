import { describe, it, expect } from "vitest";
import {
  meetsLevel,
  seesContractMoney,
  computeProjectAccess,
  computeModuleAccess,
  DEFAULT_CLIENT_PERMISSIONS,
  DEFAULT_LIMITED_PERMISSIONS,
  ACCESS_PRESETS,
  ALL_MODULES,
  TECH_LEAD_PERMISSIONS,
  startingPermissions,
  staffingPermissions,
  type MembershipLike,
} from "./rbac-core";
import type { Role, ModuleName, AccessLevel } from "@prisma/client";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

// A membership as step 2a stores it: the old membership role becomes its access role.
function membership(role: Role, permissions: { module: ModuleName; access: AccessLevel }[] = []): MembershipLike {
  return { accessRole: role === "PM" ? "PM" : role === "TEAM_MEMBER" ? "MEMBER" : "VIEWER", permissions };
}

describe("meetsLevel", () => {
  it("orders NONE < READ_LIMITED < READ_FULL < WRITE", () => {
    expect(meetsLevel("NONE", "NONE")).toBe(true);
    expect(meetsLevel("NONE", "READ_LIMITED")).toBe(false);
    expect(meetsLevel("READ_LIMITED", "NONE")).toBe(true);
    expect(meetsLevel("READ_FULL", "READ_LIMITED")).toBe(true);
    expect(meetsLevel("READ_FULL", "WRITE")).toBe(false);
    expect(meetsLevel("WRITE", "WRITE")).toBe(true);
  });
});

describe("computeProjectAccess (coarse gate)", () => {
  it("ADMIN, TPM, and PROGRAM_MANAGER always pass, regardless of membership", () => {
    expect(computeProjectAccess(asRole("ADMIN"), null)).toBe(true);
    expect(computeProjectAccess(asRole("TPM"), null)).toBe(true);
    expect(computeProjectAccess(asRole("PROGRAM_MANAGER"), null)).toBe(true);
  });

  it("PROGRAM_MANAGER (Management) drills into every project read-only, same blanket rule as TPM", () => {
    expect(computeProjectAccess(asRole("PROGRAM_MANAGER"), null)).toBe(true);
    expect(computeProjectAccess(asRole("PROGRAM_MANAGER"), membership("PM"))).toBe(true);
  });

  it("PM / CLIENT / LIMITED require an explicit membership row", () => {
    expect(computeProjectAccess(asRole("PM"), null)).toBe(false);
    expect(computeProjectAccess(asRole("PM"), membership("PM"))).toBe(true);
    expect(computeProjectAccess(asRole("CLIENT"), null)).toBe(false);
    expect(computeProjectAccess(asRole("CLIENT"), membership("CLIENT"))).toBe(true);
    expect(computeProjectAccess(asRole("LIMITED"), null)).toBe(false);
    expect(computeProjectAccess(asRole("LIMITED"), membership("LIMITED"))).toBe(true);
  });
});

describe("computeModuleAccess — role x module matrix", () => {
  it("ADMIN gets WRITE on every module, with or without a membership row", () => {
    for (const m of ALL_MODULES) {
      expect(computeModuleAccess(asRole("ADMIN"), null, m)).toBe("WRITE");
      expect(computeModuleAccess(asRole("ADMIN"), membership("PM"), m)).toBe("WRITE");
    }
  });

  it("TPM gets READ_FULL on every module, never WRITE through the normal path", () => {
    for (const m of ALL_MODULES) {
      expect(computeModuleAccess(asRole("TPM"), null, m)).toBe("READ_FULL");
    }
  });

  it("PROGRAM_MANAGER gets READ_FULL on every module except Decision Log and Action Items", () => {
    const excluded: ModuleName[] = ["DECISION_LOG", "ACTION_ITEMS"];
    for (const m of ALL_MODULES) {
      const expected = excluded.includes(m) ? "NONE" : "READ_FULL";
      expect(computeModuleAccess(asRole("PROGRAM_MANAGER"), null, m)).toBe(expected);
      // Membership is irrelevant — same blanket rule regardless.
      expect(computeModuleAccess(asRole("PROGRAM_MANAGER"), membership("PM"), m)).toBe(expected);
    }
  });

  it("PM gets WRITE on every module of their assigned project, NONE without membership", () => {
    for (const m of ALL_MODULES) {
      expect(computeModuleAccess(asRole("PM"), membership("PM"), m)).toBe("WRITE");
      expect(computeModuleAccess(asRole("PM"), null, m)).toBe("NONE");
    }
  });

  it("a PM membership stops writing once the person's global role drops below PM", () => {
    for (const role of ["CLIENT", "LIMITED"] as Role[]) {
      expect(computeModuleAccess(asRole(role), membership("PM"), "PM_CHECKLIST")).toBe("NONE");
      expect(computeModuleAccess(asRole(role), membership("PM", [{ module: "MILESTONES", access: "READ_LIMITED" }]), "MILESTONES")).toBe("READ_LIMITED");
    }
  });


  it("CLIENT/LIMITED get NONE for any module with no explicit permission row (secure by default)", () => {
    expect(computeModuleAccess(asRole("CLIENT"), membership("CLIENT", []), "MILESTONES")).toBe("NONE");
    expect(computeModuleAccess(asRole("LIMITED"), membership("LIMITED", []), "PM_CHECKLIST")).toBe("NONE");
  });

  it("CLIENT/LIMITED get exactly what their ModulePermission rows grant", () => {
    const mem = membership("CLIENT", [
      { module: "MILESTONES", access: "READ_FULL" },
      { module: "RISK_REGISTER", access: "NONE" },
    ]);
    expect(computeModuleAccess(asRole("CLIENT"), mem, "MILESTONES")).toBe("READ_FULL");
    expect(computeModuleAccess(asRole("CLIENT"), mem, "RISK_REGISTER")).toBe("NONE");
    expect(computeModuleAccess(asRole("CLIENT"), mem, "CR_LOG")).toBe("NONE"); // no row at all -> NONE
  });

  it("guests only read: a Write row gives a Viewer Read full", () => {
    const mem = membership("CLIENT", [{ module: "UAT", access: "WRITE" }]);
    expect(computeModuleAccess(asRole("CLIENT"), mem, "UAT")).toBe("READ_FULL");
    expect(computeModuleAccess(asRole("LIMITED"), membership("LIMITED", [{ module: "RELEASE", access: "WRITE" }]), "RELEASE")).toBe("READ_FULL");
    // A Member's Write row still writes.
    expect(computeModuleAccess(asRole("TEAM_MEMBER"), membership("TEAM_MEMBER", [{ module: "DEV_CHECKLIST", access: "WRITE" }]), "DEV_CHECKLIST")).toBe("WRITE");
  });

  it("a PM membership writes for a Project user whether or not they lead another project yet", () => {
    expect(computeModuleAccess(asRole("PM", false), membership("PM"), "PM_CHECKLIST")).toBe("WRITE");
  });

  it("View all projects reads every project without money, and never lowers what their own membership gives", () => {
    const viewer = { ...asRole("TEAM_MEMBER"), viewAllProjects: true };
    expect(computeProjectAccess(viewer, null)).toBe(true);
    expect(computeModuleAccess(viewer, null, "MILESTONES")).toBe("READ_LIMITED");
    expect(computeModuleAccess(viewer, null, "DECISION_LOG")).toBe("NONE");
    // On their own project a Member's Write row and a PM membership still write.
    expect(computeModuleAccess(viewer, membership("TEAM_MEMBER", [{ module: "DEV_CHECKLIST", access: "WRITE" }]), "DEV_CHECKLIST")).toBe("WRITE");
    expect(computeModuleAccess({ ...asRole("PM"), viewAllProjects: true }, membership("PM"), "DECISION_LOG")).toBe("WRITE");
    // A Guest with the tick set by mistake gets nothing from it.
    expect(computeProjectAccess({ ...asRole("LIMITED"), viewAllProjects: true }, null)).toBe(false);
  });

  it("a Tech Lead writes through their rows, like a Member", () => {
    const tl: MembershipLike = { accessRole: "TECH_LEAD", permissions: TECH_LEAD_PERMISSIONS };
    expect(computeModuleAccess(asRole("TEAM_MEMBER"), tl, "DELIVERY")).toBe("WRITE");
    expect(computeModuleAccess(asRole("TEAM_MEMBER"), tl, "MILESTONES")).toBe("READ_LIMITED");
  });

  it("Sees money turns Read limited into Read full on a membership and with View all projects", () => {
    const tl: MembershipLike = { accessRole: "TECH_LEAD", permissions: TECH_LEAD_PERMISSIONS };
    const withTick = { ...asRole("TEAM_MEMBER"), seesMoney: true };
    expect(computeModuleAccess(withTick, tl, "MILESTONES")).toBe("READ_FULL");
    expect(computeModuleAccess(withTick, tl, "DELIVERY")).toBe("WRITE");
    expect(computeModuleAccess(withTick, tl, "DEPENDENCIES")).toBe("WRITE");
    expect(computeModuleAccess({ ...withTick, viewAllProjects: true }, null, "MILESTONES")).toBe("READ_FULL");
    // Areas they don't have stay hidden, and a Guest never gets money.
    expect(computeModuleAccess(withTick, membership("TEAM_MEMBER", []), "MILESTONES")).toBe("NONE");
    const guestViewer: MembershipLike = { accessRole: "VIEWER", permissions: [{ module: "MILESTONES", access: "READ_LIMITED" }] };
    expect(computeModuleAccess({ ...asRole("LIMITED"), seesMoney: true }, guestViewer, "MILESTONES")).toBe("READ_LIMITED");
  });

  it("Management and Admin without Sees money read every area with money hidden", () => {
    expect(computeModuleAccess({ ...asRole("PROGRAM_MANAGER"), seesMoney: false }, null, "MILESTONES")).toBe("READ_LIMITED");
    expect(computeModuleAccess({ ...asRole("TPM"), seesMoney: false }, null, "DASHBOARD")).toBe("READ_LIMITED");
    expect(computeModuleAccess(asRole("PROGRAM_MANAGER"), null, "MILESTONES")).toBe("READ_FULL");
  });

  it("a global CLIENT/LIMITED/PM role with no membership on THIS project is NONE everywhere (isolation)", () => {
    // This is the crux of the Project-A-vs-Project-B isolation guarantee:
    // holding a role globally means nothing without a membership row for
    // this specific project.
    for (const role of ["PM", "CLIENT", "LIMITED"] as Role[]) {
      for (const m of ALL_MODULES) {
        expect(computeModuleAccess(asRole(role), null, m)).toBe("NONE");
      }
    }
  });
});

describe("seesContractMoney", () => {
  it("needs Read full on Milestones & Payments, wherever the contract shows", () => {
    expect(seesContractMoney("WRITE")).toBe(true);
    expect(seesContractMoney("READ_FULL")).toBe(true);
    expect(seesContractMoney("READ_LIMITED")).toBe(false);
    expect(seesContractMoney("NONE")).toBe(false);
  });

  it("a new client or Tech Lead never sees it; the money tick lifts a Tech Lead's Milestones to Read full", () => {
    const ms = (perms: { module: ModuleName; access: AccessLevel }[]) => perms.find((p) => p.module === "MILESTONES")!.access;
    expect(seesContractMoney(ms(DEFAULT_CLIENT_PERMISSIONS))).toBe(false);
    expect(seesContractMoney(ms(TECH_LEAD_PERMISSIONS))).toBe(false);
    const tl: MembershipLike = { accessRole: "TECH_LEAD", permissions: TECH_LEAD_PERMISSIONS };
    const withMoney = { ...asRole("TEAM_MEMBER"), seesMoney: true };
    expect(seesContractMoney(computeModuleAccess(withMoney, tl, "MILESTONES"))).toBe(true);
    expect(seesContractMoney(computeModuleAccess(asRole("TEAM_MEMBER"), tl, "MILESTONES"))).toBe(false);
  });
});

describe("DEFAULT_CLIENT_PERMISSIONS", () => {
  it("locks down Risk Register, CR Log, and PM Plan by default", () => {
    const byModule = Object.fromEntries(DEFAULT_CLIENT_PERMISSIONS.map((p) => [p.module, p.access]));
    expect(byModule.RISK_REGISTER).toBe("NONE");
    expect(byModule.CR_LOG).toBe("NONE");
    expect(byModule.PM_PLAN).toBe("NONE");
  });

  it("shows milestones, checklist and dashboard progress in limited form, so no payment amounts (decision 6)", () => {
    const byModule = Object.fromEntries(DEFAULT_CLIENT_PERMISSIONS.map((p) => [p.module, p.access]));
    expect(byModule.MILESTONES).toBe("READ_LIMITED");
    expect(byModule.PM_CHECKLIST).toBe("READ_LIMITED");
    expect(byModule.DEVOPS_CHECKLIST).toBe("READ_LIMITED");
    expect(byModule.DELIVERY_QA_CHECKLIST).toBe("READ_LIMITED");
    expect(byModule.CREATIVE_XR_CHECKLIST).toBe("READ_LIMITED");
    expect(byModule.DASHBOARD).toBe("READ_LIMITED");
  });

  it("covers every module exactly once", () => {
    const modules = DEFAULT_CLIENT_PERMISSIONS.map((p) => p.module).sort();
    expect(modules).toEqual([...ALL_MODULES].sort());
  });
});

describe("DEFAULT_LIMITED_PERMISSIONS", () => {
  it("grants READ_LIMITED on every module", () => {
    const byModule = Object.fromEntries(DEFAULT_LIMITED_PERMISSIONS.map((p) => [p.module, p.access]));
    for (const m of ALL_MODULES) {
      expect(byModule[m]).toBe("READ_LIMITED");
    }
  });

  it("covers every module exactly once", () => {
    const modules = DEFAULT_LIMITED_PERMISSIONS.map((p) => p.module).sort();
    expect(modules).toEqual([...ALL_MODULES].sort());
  });
});

describe("ACCESS_PRESETS", () => {
  it("has a unique key per preset, each covering every module exactly once", () => {
    const keys = ACCESS_PRESETS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const preset of ACCESS_PRESETS) {
      const modules = preset.permissions.map((p) => p.module).sort();
      expect(modules).toEqual([...ALL_MODULES].sort());
    }
  });

  it("'full-visibility' grants READ_FULL everywhere", () => {
    const preset = ACCESS_PRESETS.find((p) => p.key === "full-visibility")!;
    for (const p of preset.permissions) {
      expect(p.access).toBe("READ_FULL");
    }
  });

  it("'no-access' clears every module to NONE", () => {
    const preset = ACCESS_PRESETS.find((p) => p.key === "no-access")!;
    for (const p of preset.permissions) {
      expect(p.access).toBe("NONE");
    }
  });
});

describe("startingPermissions", () => {
  const level = (perms: { module: ModuleName; access: AccessLevel }[], m: ModuleName) => perms.find((p) => p.module === m)?.access;

  it("a Tech Lead writes what builds and ships the product, reads the budget and CR rates, and not the contract (decision 5)", () => {
    const tl = startingPermissions("TECH_LEAD");
    for (const m of ["DELIVERY", "DEV_CHECKLIST", "DEVOPS_CHECKLIST", "DELIVERY_QA_CHECKLIST", "CREATIVE_XR_CHECKLIST", "RELEASE", "UAT", "DEPENDENCIES", "RISK_REGISTER", "ACTION_ITEMS"] as ModuleName[]) {
      expect([m, level(tl, m)]).toEqual([m, "WRITE"]);
    }
    for (const m of ["PM_CHECKLIST", "DECISION_LOG", "MILESTONES"] as ModuleName[]) expect([m, level(tl, m)]).toEqual([m, "READ_LIMITED"]);
    for (const m of ["DASHBOARD", "PM_PLAN", "CR_LOG"] as ModuleName[]) expect([m, level(tl, m)]).toEqual([m, "READ_FULL"]);
    expect(seesContractMoney(level(tl, "MILESTONES")!)).toBe(false);
    expect(tl).toHaveLength(ALL_MODULES.length);
  });

  it("a Member starts like the staffing plan, a PM with no rows, a Viewer locked down or Read limited", () => {
    expect(startingPermissions("MEMBER")).toEqual(staffingPermissions([]));
    expect(startingPermissions("PM")).toEqual([]);
    expect(startingPermissions("VIEWER")).toEqual(DEFAULT_CLIENT_PERMISSIONS);
    expect(startingPermissions("VIEWER", "read-limited")).toEqual(DEFAULT_LIMITED_PERMISSIONS);
    expect(startingPermissions("VIEWER").some((p) => p.access === "WRITE")).toBe(false);
  });
});
