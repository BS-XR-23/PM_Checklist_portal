// User access steps 2a and 2b against a database: a row created with only an
// old role gets its level, presales tick and access role filled in (step 2b
// keeps that for scripts and older tests), but a role change no longer moves
// them; "PM on a project" comes from PM memberships on projects that aren't
// deleted; and guests only read.
// Same mocking as tests/client-pages.integration.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { can, subjectFromOldRole } from "@/lib/access-core";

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

const ROLES: Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER", "PM", "TEAM_MEMBER", "CLIENT", "LIMITED"];

describe("portal levels", () => {
  const stamp = Date.now();
  const userIds: string[] = [];
  const projectIds: string[] = [];
  const newUser = async (key: string, role: Role) => {
    const u = await prisma.user.create({ data: { email: `test-lv-${key}-${stamp}@example.test`, name: `[TEST] lv ${key}`, passwordHash: "", role } });
    userIds.push(u.id);
    return u;
  };
  const newProject = async (key: string) => {
    const p = await prisma.project.create({ data: { name: `[TEST] Levels ${key} ${stamp}` } });
    projectIds.push(p.id);
    return p;
  };

  beforeAll(() => {
    currentSessionUserId = null;
  });

  afterAll(async () => {
    await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  it("fills in level and the presales tick from a role-only insert, and nothing after that", async () => {
    for (const role of ROLES) {
      const u = await newUser(role.toLowerCase(), role);
      const expected = subjectFromOldRole(role);
      expect([role, u.level, u.presalesAccess, u.seesMoney]).toEqual([role, expected.level, expected.presalesAccess, expected.seesMoney]);
    }
    // The screens set the level now; a role change on its own moves nothing.
    const changed = await prisma.user.update({ where: { id: userIds[3] }, data: { role: "LIMITED" } });
    expect([changed.level, changed.presalesAccess]).toEqual(["PROJECT_USER", true]);
    // A level written with the insert is kept.
    const explicit = await prisma.user.create({
      data: { email: `test-lv-explicit-${stamp}@example.test`, name: "[TEST] lv explicit", passwordHash: "", role: "TEAM_MEMBER", level: "MANAGEMENT" },
    });
    userIds.push(explicit.id);
    expect([explicit.level, explicit.presalesAccess]).toEqual(["MANAGEMENT", false]);
  });

  it("fills in the access role from the membership role", async () => {
    const project = await newProject("roles");
    const pairs: [Role, string][] = [["PM", "PM"], ["TEAM_MEMBER", "MEMBER"], ["CLIENT", "VIEWER"], ["LIMITED", "VIEWER"]];
    for (const [role, accessRole] of pairs) {
      const u = await newUser(`m-${role.toLowerCase()}`, role);
      const m = await prisma.projectMembership.create({ data: { userId: u.id, projectId: project.id, role } });
      expect([role, m.accessRole]).toEqual([role, accessRole]);
    }
    // An access role written with the insert is kept.
    const lead = await newUser("m-lead", "TEAM_MEMBER");
    const tl = await prisma.projectMembership.create({ data: { userId: lead.id, projectId: project.id, role: "TEAM_MEMBER", accessRole: "TECH_LEAD" } });
    expect(tl.accessRole).toBe("TECH_LEAD");
  });

  it("counts someone as leading projects only while they're PM on one that isn't deleted", async () => {
    const { getCurrentUser } = await import("@/lib/rbac");
    const pm = await newUser("lead", "PM");
    currentSessionUserId = pm.id;
    const before = await getCurrentUser();
    expect(before?.leadsProjects).toBe(false);
    expect(can(before, "lessons.view")).toBe(false);
    expect(can(before, "presales.write")).toBe(true); // the tick, not the projects

    const project = await newProject("lead");
    await prisma.projectMembership.create({ data: { userId: pm.id, projectId: project.id, role: "PM" } });
    const after = await getCurrentUser();
    expect(after?.leadsProjects).toBe(true);
    expect(can(after, "lessons.view")).toBe(true);

    await prisma.project.update({ where: { id: project.id }, data: { deletedAt: new Date() } });
    expect((await getCurrentUser())?.leadsProjects).toBe(false);
    currentSessionUserId = null;
  });

  it("never lets a guest write, even with a Write row", async () => {
    const { getModuleAccess } = await import("@/lib/rbac");
    const project = await newProject("guest");
    const guest = await newUser("guest", "LIMITED");
    const m = await prisma.projectMembership.create({ data: { userId: guest.id, projectId: project.id, role: "LIMITED" } });
    await prisma.modulePermission.create({ data: { membershipId: m.id, module: "UAT", access: "WRITE" } });
    currentSessionUserId = guest.id;
    expect(await getModuleAccess(project.id, "UAT")).toBe("READ_FULL");
    currentSessionUserId = null;
  });
});
