// Staffing gives access (step C), against a real database — same mocking as
// tests/resourcing.integration.test.ts. A Team member put on a project's
// staffing plan can open it and edit only the checklists their roles own;
// the access stops the day after their end date, even before the daily job
// tidies up; a global PM staffed as a Team member isn't that project's PM;
// the project's PM can fine-tune a Team member's access but not a Guest's.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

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
const actAs = (userId: string | null) => {
  currentSessionUserId = userId;
};

describe("staffing gives access", () => {
  const stamp = Date.now();
  let project: { id: string };
  let pmUserId: string;
  let teamUser: { id: string; name: string };
  let otherPmUser: { id: string };
  let guestUser: { id: string };
  let teamPerson: { id: string };
  let otherPmPerson: { id: string };
  let guestPerson: { id: string };
  let qaLeadRoleId: string;
  let developerRoleId: string;

  beforeAll(async () => {
    const roles = await prisma.projectRole.findMany({ where: { key: { in: ["QA_LEAD", "DEVELOPER"] } } });
    qaLeadRoleId = roles.find((r) => r.key === "QA_LEAD")!.id;
    developerRoleId = roles.find((r) => r.key === "DEVELOPER")!.id;

    project = await prisma.project.create({ data: { name: "[TEST] Staffing access", contractValue: 10000 } });
    const passwordHash = await bcrypt.hash("test-password-not-used", 10);
    const mk = (tag: string, role: "PM" | "TEAM_MEMBER" | "LIMITED") =>
      prisma.user.create({ data: { email: `test-sa-${tag}-${stamp}@example.test`, name: `[TEST] ${tag}`, passwordHash, role } });
    pmUserId = (await mk("pm", "PM")).id;
    teamUser = await mk("team", "TEAM_MEMBER");
    otherPmUser = await mk("other-pm", "PM");
    guestUser = await mk("guest", "LIMITED");
    await prisma.projectMembership.create({ data: { userId: pmUserId, projectId: project.id, role: "PM" } });

    teamPerson = await prisma.person.create({ data: { name: "[TEST] Team person", userId: teamUser.id } });
    otherPmPerson = await prisma.person.create({ data: { name: "[TEST] Other PM person", userId: otherPmUser.id } });
    guestPerson = await prisma.person.create({ data: { name: "[TEST] Guest person", userId: guestUser.id } });

    // QA Lead owns an item on the Dev checklist here.
    await prisma.checklistItem.create({ data: { projectId: project.id, type: "DEV", order: 9101, stage: "Development", itemText: "[TEST] QA lead item", ownerRole: "QA_LEAD" } });
  });

  afterAll(async () => {
    await prisma.checklistItem.deleteMany({ where: { projectId: project.id } });
    await prisma.projectEngagement.deleteMany({ where: { projectId: project.id } });
    await prisma.projectMembership.deleteMany({ where: { projectId: project.id } });
    await prisma.person.deleteMany({ where: { id: { in: [teamPerson.id, otherPmPerson.id, guestPerson.id] } } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.deleteMany({ where: { id: { in: [pmUserId, teamUser.id, otherPmUser.id, guestUser.id] } } });
  });

  it("staffing a Team member gives them the project, writing only the checklists their role owns", async () => {
    const { addStaffingRow } = await import("@/app/projects/[projectId]/resourcing/resourcing-actions");
    actAs(pmUserId);
    const result = await addStaffingRow(project.id, { roleId: qaLeadRoleId, personId: teamPerson.id, startDate: null, endDate: null });
    expect(result.access.given).toEqual([teamUser.name]);

    const m = await prisma.projectMembership.findUniqueOrThrow({ where: { userId_projectId: { userId: teamUser.id, projectId: project.id } }, include: { permissions: true } });
    expect(m).toMatchObject({ role: "TEAM_MEMBER", viaStaffing: true });

    const { requireProjectAccess, requireModuleWrite, getModuleAccess } = await import("@/lib/rbac");
    actAs(teamUser.id);
    await expect(requireProjectAccess(project.id)).resolves.toMatchObject({ id: teamUser.id });
    await expect(requireModuleWrite(project.id, "DEV_CHECKLIST")).resolves.toMatchObject({ id: teamUser.id });
    await expect(requireModuleWrite(project.id, "PM_CHECKLIST")).rejects.toThrow(/permission to change/);
    expect(await getModuleAccess(project.id, "MILESTONES")).toBe("NONE");
  });

  it("a Guest on the staffing plan gets nothing from it", async () => {
    const { addStaffingRow } = await import("@/app/projects/[projectId]/resourcing/resourcing-actions");
    actAs(pmUserId);
    const result = await addStaffingRow(project.id, { roleId: developerRoleId, personId: guestPerson.id, startDate: null, endDate: null });
    expect(result.access.given).toEqual([]);
    expect(await prisma.projectMembership.findUnique({ where: { userId_projectId: { userId: guestUser.id, projectId: project.id } } })).toBeNull();
  });

  it("a global PM staffed here is a Team member, not this project's PM", async () => {
    const { addStaffingRow } = await import("@/app/projects/[projectId]/resourcing/resourcing-actions");
    actAs(pmUserId);
    await addStaffingRow(project.id, { roleId: developerRoleId, personId: otherPmPerson.id, startDate: null, endDate: null });

    const { isProjectPm, requireUser } = await import("@/lib/rbac");
    actAs(otherPmUser.id);
    // Setup, Integrations, Activity and Team all check this.
    expect(await isProjectPm(await requireUser(), project.id)).toBe(false);
  });

  it("the project's PM can fine-tune a Team member, and Reset goes back to the staffing access", async () => {
    const { setModulePermission, resetStaffingAccess } = await import("@/app/projects/[projectId]/team/team-actions");
    const m = await prisma.projectMembership.findUniqueOrThrow({ where: { userId_projectId: { userId: teamUser.id, projectId: project.id } } });
    actAs(pmUserId);
    await setModulePermission(m.id, project.id, "PM_PLAN", "READ_FULL");
    expect((await prisma.projectMembership.findUniqueOrThrow({ where: { id: m.id } })).accessCustomized).toBe(true);

    await resetStaffingAccess(m.id, project.id);
    const after = await prisma.projectMembership.findUniqueOrThrow({ where: { id: m.id }, include: { permissions: true } });
    expect(after.accessCustomized).toBe(false);
    expect(after.permissions.find((p) => p.module === "PM_PLAN")?.access).toBe("NONE");

    // ...but not remove it by hand: it ends with the staffing dates.
    const { removeProjectMember } = await import("@/app/projects/[projectId]/team/team-actions");
    actAs(pmUserId);
    await expect(removeProjectMember(m.id, project.id)).rejects.toThrow();
  });

  it("access stops once the end date has passed, before the daily job runs", async () => {
    const yesterday = new Date(new Date().setHours(0, 0, 0, 0) - 86400000);
    await prisma.projectEngagement.updateMany({ where: { projectId: project.id, personId: teamPerson.id }, data: { endDate: yesterday } });

    const { requireProjectAccess } = await import("@/lib/rbac");
    actAs(teamUser.id);
    await expect(requireProjectAccess(project.id)).rejects.toThrow("NOT_FOUND");

    const { syncStaffingAccess } = await import("@/lib/staffing-access");
    expect((await syncStaffingAccess(project.id)).ended).toEqual([teamUser.name]);
    expect(await prisma.projectMembership.findUnique({ where: { userId_projectId: { userId: teamUser.id, projectId: project.id } } })).toBeNull();
  });
});
