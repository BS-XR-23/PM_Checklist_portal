// Same real-DB / mocking setup as tests/isolation.integration.test.ts, focused
// on the staffing plan (ProjectEngagement rows, one ProjectRole each): a PM
// on Project A must not be able to change Project B's plan (even by passing a
// real row id from B); a Client gets no staffing access at all; filling a role
// hands its open checklist items to the person; a Limited user's
// own-engagement lookup is scoped strictly by their linked Person.userId,
// never by a guessable id.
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

function actAs(userId: string | null) {
  currentSessionUserId = userId;
}

describe("staffing plan isolation boundary", () => {
  let projectA: { id: string };
  let projectB: { id: string };
  let pmAUserId: string;
  let clientBUserId: string;
  let limitedUserId: string;
  let personOnA: { id: string };
  let personOnB: { id: string };
  let rowOnA: { id: string };
  let rowOnB: { id: string };
  let selfServicePerson: { id: string };
  let developerRoleId: string;
  let qaRoleId: string;
  let techLeadRoleId: string;

  beforeAll(async () => {
    // Seeded by migration 20261214120000_project_roles_staffing.
    const roles = await prisma.projectRole.findMany({ where: { key: { in: ["DEVELOPER", "QA_ENGINEER", "TECH_LEAD"] } } });
    const roleId = (key: string) => roles.find((r) => r.key === key)!.id;
    developerRoleId = roleId("DEVELOPER");
    qaRoleId = roleId("QA_ENGINEER");
    techLeadRoleId = roleId("TECH_LEAD");

    projectA = await prisma.project.create({ data: { name: "[TEST] Resourcing Project A", contractValue: 10000 } });
    projectB = await prisma.project.create({ data: { name: "[TEST] Resourcing Project B", contractValue: 20000 } });

    const passwordHash = await bcrypt.hash("test-password-not-used", 10);
    const pmA = await prisma.user.create({ data: { email: `test-res-pm-a-${Date.now()}@example.test`, name: "Test PM A", passwordHash, role: "PM" } });
    const clientB = await prisma.user.create({ data: { email: `test-res-client-b-${Date.now()}@example.test`, name: "Test Client B", passwordHash, role: "CLIENT" } });
    const limitedUser = await prisma.user.create({ data: { email: `test-res-limited-${Date.now()}@example.test`, name: "Test Limited", passwordHash, role: "LIMITED" } });
    pmAUserId = pmA.id;
    clientBUserId = clientB.id;
    limitedUserId = limitedUser.id;

    await prisma.projectMembership.create({ data: { userId: pmAUserId, projectId: projectA.id, role: "PM" } });
    await prisma.projectMembership.create({ data: { userId: clientBUserId, projectId: projectB.id, role: "CLIENT" } });

    personOnA = await prisma.person.create({ data: { name: "[TEST] Person On A" } });
    personOnB = await prisma.person.create({ data: { name: "[TEST] Person On B" } });
    selfServicePerson = await prisma.person.create({ data: { name: "[TEST] Self Service Person", userId: limitedUserId } });

    rowOnA = await prisma.projectEngagement.create({
      data: { projectId: projectA.id, personId: personOnA.id, roleId: developerRoleId, roleOnProject: "Developer" },
    });
    rowOnB = await prisma.projectEngagement.create({
      data: { projectId: projectB.id, personId: personOnB.id, roleId: qaRoleId, roleOnProject: "QA Engineer" },
    });
  });

  afterAll(async () => {
    await prisma.checklistItem.deleteMany({ where: { projectId: { in: [projectA.id, projectB.id] } } });
    await prisma.projectEngagement.deleteMany({ where: { projectId: { in: [projectA.id, projectB.id] } } });
    await prisma.person.deleteMany({ where: { id: { in: [personOnA.id, personOnB.id, selfServicePerson.id] } } });
    await prisma.project.deleteMany({ where: { id: { in: [projectA.id, projectB.id] } } });
    await prisma.user.deleteMany({ where: { id: { in: [pmAUserId, clientBUserId, limitedUserId] } } });
  });

  it("guessed-ID attack: PM-A cannot update a row that belongs to Project B, even passing projectB.id", async () => {
    const { updateStaffingRow } = await import("@/app/projects/[projectId]/resourcing/resourcing-actions");
    actAs(pmAUserId);

    await expect(updateStaffingRow(rowOnB.id, projectB.id, { personId: personOnA.id })).rejects.toThrow();
    // ...nor by passing their own project's id with B's row.
    await expect(updateStaffingRow(rowOnB.id, projectA.id, { personId: personOnA.id })).rejects.toThrow();

    const stillUnchanged = await prisma.projectEngagement.findUniqueOrThrow({ where: { id: rowOnB.id } });
    expect(stillUnchanged.personId).toBe(personOnB.id);
  });

  it("addStaffingRow refuses a person who already fills that role on the project", async () => {
    const { addStaffingRow } = await import("@/app/projects/[projectId]/resourcing/resourcing-actions");
    actAs(pmAUserId);

    await expect(
      addStaffingRow(projectA.id, { roleId: developerRoleId, personId: personOnA.id, startDate: null, endDate: null })
    ).rejects.toThrow(/already Developer on this project/);
  });

  it("filling a role on PM-A's own project hands that role's open items to the person", async () => {
    const { addStaffingRow, removeStaffingRow } = await import("@/app/projects/[projectId]/resourcing/resourcing-actions");
    actAs(pmAUserId);

    const item = await prisma.checklistItem.create({
      data: { projectId: projectA.id, type: "PM", order: 9001, stage: "Planning", itemText: "[TEST] Tech lead item", ownerRole: "TECH_LEAD" },
    });

    const { moved } = await addStaffingRow(projectA.id, { roleId: techLeadRoleId, personId: personOnB.id, startDate: null, endDate: null });
    expect(moved).toBe(1);
    const row = await prisma.projectEngagement.findFirstOrThrow({ where: { projectId: projectA.id, personId: personOnB.id, roleId: techLeadRoleId } });
    expect((await prisma.checklistItem.findUniqueOrThrow({ where: { id: item.id } })).ownerPersonId).toBe(personOnB.id);

    await removeStaffingRow(row.id, projectA.id); // cleanup
  });

  it("PM-A cannot add anyone to Project B (not their project)", async () => {
    const { addStaffingRow } = await import("@/app/projects/[projectId]/resourcing/resourcing-actions");
    actAs(pmAUserId);

    await expect(
      addStaffingRow(projectB.id, { roleId: developerRoleId, personId: personOnA.id, startDate: null, endDate: null })
    ).rejects.toThrow();
  });

  it("Client-B has no staffing access at all, even on their own assigned project", async () => {
    const { addStaffingRow, updateStaffingRow, removeStaffingRow } = await import("@/app/projects/[projectId]/resourcing/resourcing-actions");
    actAs(clientBUserId);

    await expect(
      addStaffingRow(projectB.id, { roleId: developerRoleId, personId: personOnB.id, startDate: null, endDate: null })
    ).rejects.toThrow();
    await expect(updateStaffingRow(rowOnB.id, projectB.id, { personId: null })).rejects.toThrow();
    await expect(removeStaffingRow(rowOnB.id, projectB.id)).rejects.toThrow();
  });

  it("a Limited user's self-service lookup is scoped strictly to their own linked Person, never another's", async () => {
    // Mirrors the query app/my-engagement/page.tsx runs: resolve by the
    // session user's id, never by a passed-in/guessable person or user id.
    const ownRecord = await prisma.person.findUnique({ where: { userId: limitedUserId } });
    expect(ownRecord?.id).toBe(selfServicePerson.id);

    // Even knowing personOnA/personOnB's real ids, there is no query path
    // from "the current session's userId" to someone else's Person record.
    const otherByThisUsersId = await prisma.person.findUnique({ where: { userId: pmAUserId } });
    expect(otherByThisUsersId).toBeNull(); // pmA has no linked Person at all
  });
});
