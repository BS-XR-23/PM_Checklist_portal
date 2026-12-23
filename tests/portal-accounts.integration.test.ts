// User access step 2b against a database: Portal accounts set levels and
// ticks (a Super Admin any, an Admin only Project users and Guests), the Team
// tab sets project roles (an Admin may too), a first PM project gives the
// Presales & clients tick, and View all projects opens every project read-only.
// Step 2c: Sees money, given only by a Super Admin, lifts Read limited.
// Same mocking as tests/portal-levels.integration.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PortalLevel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_CLIENT_PERMISSIONS, DEFAULT_LIMITED_PERMISSIONS, TECH_LEAD_PERMISSIONS } from "@/lib/rbac-core";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let currentSessionUserId: string | null = null;
vi.mock("next-auth", () => ({
  getServerSession: () => Promise.resolve(currentSessionUserId ? { user: { id: currentSessionUserId } } : null),
}));

const accounts = () => import("@/app/admin/users/user-actions");
const team = () => import("@/app/projects/[projectId]/team/team-actions");
const rows = async (membershipId: string) =>
  Object.fromEntries((await prisma.modulePermission.findMany({ where: { membershipId } })).map((p) => [p.module, p.access]));
const asMap = (perms: { module: string; access: string }[]) => Object.fromEntries(perms.map((p) => [p.module, p.access]));

describe("portal accounts and project roles", () => {
  const stamp = Date.now();
  const userIds: string[] = [];
  let projectId = "";
  const newUser = async (key: string, level: PortalLevel, extra: { presalesAccess?: boolean; viewAllProjects?: boolean; seesMoney?: boolean } = {}) => {
    const u = await prisma.user.create({ data: { email: `test-pa-${key}-${stamp}@example.test`, name: `[TEST] pa ${key}`, passwordHash: "", level, ...extra } });
    userIds.push(u.id);
    return u;
  };
  const as = (id: string | null) => {
    currentSessionUserId = id;
  };
  const users: Record<string, string> = {};

  beforeAll(async () => {
    users.sa = (await newUser("sa", "SUPER_ADMIN", { presalesAccess: true, seesMoney: true })).id;
    users.admin = (await newUser("admin", "ADMIN", { presalesAccess: true, seesMoney: true })).id;
    users.admin2 = (await newUser("admin2", "ADMIN", { presalesAccess: true, seesMoney: true })).id;
    users.mgmt = (await newUser("mgmt", "MANAGEMENT", { seesMoney: true })).id;
    users.pu = (await newUser("pu", "PROJECT_USER")).id;
    users.lead = (await newUser("lead", "PROJECT_USER")).id;
    users.guest = (await newUser("guest", "GUEST")).id;
    users.viewer = (await newUser("viewer", "PROJECT_USER", { viewAllProjects: true })).id;
    projectId = (await prisma.project.create({ data: { name: `[TEST] Accounts ${stamp}` } })).id;
  });

  afterAll(async () => {
    currentSessionUserId = null;
    await prisma.project.deleteMany({ where: { id: projectId } });
    const made = await prisma.user.findMany({ where: { email: { startsWith: "test-pa-new-" } }, select: { id: true } });
    const all = [...userIds, ...made.map((u) => u.id)];
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: all } }, { entityId: { in: all } }] } });
    await prisma.person.deleteMany({ where: { name: { startsWith: `[TEST] pa person ${stamp}` } } });
    await prisma.user.deleteMany({ where: { id: { in: all } } });
  });

  it("a Super Admin creates accounts at any level; an Admin only Project users and Guests", async () => {
    const { createUser } = await accounts();
    as(users.sa);
    await createUser(`test-pa-new-m-${stamp}@example.test`, "[TEST] pa new m", "MANAGEMENT");
    const m = await prisma.user.findUniqueOrThrow({ where: { email: `test-pa-new-m-${stamp}@example.test` } });
    expect([m.level, m.presalesAccess, m.seesMoney, m.role]).toEqual(["MANAGEMENT", false, true, "PROGRAM_MANAGER"]);

    as(users.admin);
    await createUser(`test-pa-new-p-${stamp}@example.test`, "[TEST] pa new p", "PROJECT_USER");
    const p = await prisma.user.findUniqueOrThrow({ where: { email: `test-pa-new-p-${stamp}@example.test` } });
    expect([p.level, p.presalesAccess, p.seesMoney, p.role]).toEqual(["PROJECT_USER", false, false, "TEAM_MEMBER"]);
    await expect(createUser(`test-pa-new-a-${stamp}@example.test`, "[TEST] pa new a", "ADMIN")).rejects.toThrow(/Only a Super Admin/);

    as(users.mgmt);
    await expect(createUser(`test-pa-new-x-${stamp}@example.test`, "[TEST] pa new x", "GUEST")).rejects.toThrow(/Super Admin or an Admin/);
  });

  it("new accounts start with the server's default or a random password, and choose their own at the first sign-in", async () => {
    const { createUser, createAccountForPerson, importUsersCsv } = await accounts();
    const bcrypt = (await import("bcryptjs")).default;
    const { randomBytes } = await import("crypto");
    const byEmail = (key: string) => prisma.user.findUniqueOrThrow({ where: { email: `test-pa-new-${key}-${stamp}@example.test` } });
    as(users.sa);

    // No default on the server: a random one, shown once.
    const random = await createUser(`test-pa-new-r-${stamp}@example.test`, "[TEST] pa new r", "GUEST");
    expect(random.tempPassword).toHaveLength(12);
    const r = await byEmail("r");
    expect(r.mustChangePassword).toBe(true);
    expect(await bcrypt.compare(random.tempPassword!, r.passwordHash)).toBe(true);

    // Made at run time: no password is written in the repository.
    const configured = randomBytes(6).toString("hex");
    vi.stubEnv("DEFAULT_RESET_PASSWORD", configured);
    try {
      expect(await createUser(`test-pa-new-d-${stamp}@example.test`, "[TEST] pa new d", "GUEST")).toEqual({ tempPassword: null });
      const person = await prisma.person.create({ data: { name: `[TEST] pa person ${stamp}` } });
      expect((await createAccountForPerson(person.id, `test-pa-new-q-${stamp}@example.test`, "PROJECT_USER")).tempPassword).toBeNull();
      const file = new FormData();
      file.set("file", new Blob([`Name,Email\n[TEST] pa new i,test-pa-new-i-${stamp}@example.test\n`], { type: "text/csv" }), "users.csv");
      expect((await importUsersCsv(file)).created).toEqual([{ email: `test-pa-new-i-${stamp}@example.test`, tempPassword: null }]);
      for (const key of ["d", "q", "i"]) {
        const u = await byEmail(key);
        expect([key, u.mustChangePassword, await bcrypt.compare(configured, u.passwordHash)]).toEqual([key, true, true]);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("signing in with Microsoft switches off the password a new account was given, instead of asking for one", async () => {
    const { createUser } = await accounts();
    const { linkMicrosoftAccount } = await import("@/lib/integrations/microsoft-auth");
    const { MICROSOFT_ONLY_HASH_PREFIX } = await import("@/lib/integrations/microsoft-auth-core");
    const email = `test-pa-new-ms-${stamp}@example.test`;
    as(users.sa);
    await createUser(email, "[TEST] pa new ms", "PROJECT_USER");
    vi.stubEnv("AZURE_AD_TENANT_ID", "");
    vi.stubEnv("MICROSOFT_ALLOWED_DOMAINS", "");
    try {
      expect((await linkMicrosoftAccount({ oid: null, tid: null, email, name: "[TEST] pa new ms" }))?.email).toBe(email);
    } finally {
      vi.unstubAllEnvs();
    }
    const u = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(u.mustChangePassword).toBe(false);
    expect(u.passwordHash.startsWith(MICROSOFT_ONLY_HASH_PREFIX)).toBe(true);
    const audit = await prisma.auditLog.findMany({ where: { entityId: u.id } });
    expect(audit.map((a) => a.summary)).toContain(`${email} signed in with Microsoft: the password they were given no longer works`);
  });

  it("an Admin sets a Project user's ticks, but never an Admin's, a Guest's tick, or their own", async () => {
    const { setUserTick } = await accounts();
    as(users.admin);
    await setUserTick(users.pu, "viewAllProjects", true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: users.pu } })).viewAllProjects).toBe(true);
    await setUserTick(users.pu, "viewAllProjects", false);
    await setUserTick(users.pu, "presalesAccess", true);
    const pu = await prisma.user.findUniqueOrThrow({ where: { id: users.pu } });
    expect([pu.presalesAccess, pu.role]).toEqual([true, "PM"]); // the old role follows, for one release
    await setUserTick(users.pu, "presalesAccess", false);

    await expect(setUserTick(users.guest, "presalesAccess", true)).rejects.toThrow(/can't have/);
    await expect(setUserTick(users.admin2, "presalesAccess", false)).rejects.toThrow(/Only a Super Admin/);
    await expect(setUserTick(users.admin, "presalesAccess", false)).rejects.toThrow(/your own/);
    // Sees money stays with a Super Admin.
    await expect(setUserTick(users.pu, "seesMoney", true)).rejects.toThrow(/Only a Super Admin can give or take away Sees money/);
    const audit = await prisma.auditLog.findMany({ where: { actorId: users.admin, entityId: users.pu } });
    expect(audit.map((a) => a.summary)).toContain(`Gave View all projects to test-pa-pu-${stamp}@example.test`);
  });

  it("an Admin adds people to a project with a project role; a Guest can only be a Viewer", async () => {
    const { addProjectMember } = await team();
    as(users.admin);
    await addProjectMember(projectId, users.lead, "TECH_LEAD");
    const tl = await prisma.projectMembership.findUniqueOrThrow({ where: { userId_projectId: { userId: users.lead, projectId } } });
    expect([tl.accessRole, tl.role]).toEqual(["TECH_LEAD", "TEAM_MEMBER"]);
    expect(await rows(tl.id)).toEqual(asMap(TECH_LEAD_PERMISSIONS));

    await expect(addProjectMember(projectId, users.guest, "MEMBER")).rejects.toThrow(/only be a Viewer/);
    await expect(addProjectMember(projectId, users.mgmt, "VIEWER")).rejects.toThrow(/already sees every project/);
    await addProjectMember(projectId, users.guest, "VIEWER", "read-limited");
    const g = await prisma.projectMembership.findUniqueOrThrow({ where: { userId_projectId: { userId: users.guest, projectId } } });
    expect([g.accessRole, g.role]).toEqual(["VIEWER", "LIMITED"]);
    expect(await rows(g.id)).toEqual(asMap(DEFAULT_LIMITED_PERMISSIONS));

    as(users.mgmt);
    await expect(addProjectMember(projectId, users.pu, "MEMBER")).rejects.toThrow(/Admin or a Super Admin/);
  });

  it("a first PM project gives the Presales & clients tick, once", async () => {
    const { addProjectMember, setProjectRole } = await team();
    as(users.admin);
    await addProjectMember(projectId, users.pu, "MEMBER");
    const m = await prisma.projectMembership.findUniqueOrThrow({ where: { userId_projectId: { userId: users.pu, projectId } } });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: users.pu } })).presalesAccess).toBe(false);

    await setProjectRole(m.id, projectId, "PM");
    const after = await prisma.projectMembership.findUniqueOrThrow({ where: { id: m.id } });
    expect([after.accessRole, after.role]).toEqual(["PM", "PM"]);
    expect(await prisma.modulePermission.count({ where: { membershipId: m.id } })).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: users.pu } })).presalesAccess).toBe(true);
    const audit = await prisma.auditLog.findFirst({ where: { entityId: m.id, action: "role_change" }, orderBy: { createdAt: "desc" } });
    expect(audit?.summary).toMatch(/from Member to PM; given Presales & clients with their first PM project/);
  });

  it("the project's PM changes a Member's areas but not a Tech Lead's", async () => {
    const { setModulePermission } = await team();
    const tl = await prisma.projectMembership.findUniqueOrThrow({ where: { userId_projectId: { userId: users.lead, projectId } } });
    as(users.pu); // PM on the project since the test above
    await expect(setModulePermission(tl.id, projectId, "DELIVERY", "READ_FULL")).rejects.toThrow(/Tech Lead's or Viewer's/);
  });

  it("moving someone to Guest makes them a Viewer everywhere, locked down; nobody changes their own level", async () => {
    const { updateUserLevel, getLevelChangeImpact } = await accounts();
    as(users.admin);
    expect((await getLevelChangeImpact(users.lead, "GUEST")).projects).toEqual([{ name: `[TEST] Accounts ${stamp}`, from: "TECH_LEAD", to: "VIEWER" }]);
    await updateUserLevel(users.lead, "GUEST");
    const lead = await prisma.user.findUniqueOrThrow({ where: { id: users.lead } });
    expect([lead.level, lead.presalesAccess, lead.viewAllProjects, lead.role]).toEqual(["GUEST", false, false, "LIMITED"]);
    const m = await prisma.projectMembership.findUniqueOrThrow({ where: { userId_projectId: { userId: users.lead, projectId } } });
    expect([m.accessRole, m.role]).toEqual(["VIEWER", "LIMITED"]);
    expect(await rows(m.id)).toEqual(asMap(DEFAULT_CLIENT_PERMISSIONS));

    await expect(updateUserLevel(users.mgmt, "GUEST")).rejects.toThrow(/Only a Super Admin/);
    await expect(updateUserLevel(users.pu, "MANAGEMENT")).rejects.toThrow(/Only a Super Admin can make someone Management/);
    as(users.sa);
    await expect(updateUserLevel(users.sa, "ADMIN")).rejects.toThrow(/your own/);
  });

  it("View all projects opens every project read-only, without money", async () => {
    const { getCurrentUser, getModuleAccess, requireProjectAccess } = await import("@/lib/rbac");
    as(users.viewer);
    expect((await getCurrentUser())?.viewAllProjects).toBe(true);
    await expect(requireProjectAccess(projectId)).resolves.toBeTruthy();
    expect(await getModuleAccess(projectId, "MILESTONES")).toBe("READ_LIMITED");
    expect(await getModuleAccess(projectId, "DECISION_LOG")).toBe("NONE");
    as(users.mgmt);
    expect(await getModuleAccess(projectId, "MILESTONES")).toBe("READ_FULL");
    as(null);
  });

  it("a Super Admin gives and takes Sees money, which lifts or hides money everywhere they read", async () => {
    const { setUserTick, updateUserLevel } = await accounts();
    const { getModuleAccess } = await import("@/lib/rbac");
    as(users.sa);
    await setUserTick(users.viewer, "seesMoney", true);
    await setUserTick(users.mgmt, "seesMoney", false);
    as(users.viewer);
    expect(await getModuleAccess(projectId, "MILESTONES")).toBe("READ_FULL");
    expect(await getModuleAccess(projectId, "DECISION_LOG")).toBe("NONE");
    as(users.mgmt);
    expect(await getModuleAccess(projectId, "MILESTONES")).toBe("READ_LIMITED");

    as(users.sa);
    const audit = await prisma.auditLog.findMany({ where: { actorId: users.sa, entityId: { in: [users.viewer, users.mgmt] } } });
    expect(audit.map((a) => a.summary).sort()).toEqual([`Gave Sees money to test-pa-viewer-${stamp}@example.test`, `Took away Sees money from test-pa-mgmt-${stamp}@example.test`].sort());
    // A Guest can't have it, and moving someone to Project user doesn't carry money over.
    await expect(setUserTick(users.guest, "seesMoney", true)).rejects.toThrow(/can't have/);
    await updateUserLevel(users.admin2, "PROJECT_USER");
    const moved = await prisma.user.findUniqueOrThrow({ where: { id: users.admin2 } });
    expect([moved.level, moved.presalesAccess, moved.seesMoney]).toEqual(["PROJECT_USER", true, false]);
    await updateUserLevel(users.admin2, "MANAGEMENT");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: users.admin2 } })).seesMoney).toBe(true);
    as(null);
  });
});
