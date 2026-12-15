// "Check WBS impact" on a change request (plan section 8, item 9), against a
// real database — same mocking as uat-note-ai.integration.test.ts. The AI
// model gets only WBS numbers and titles, and only for the project's PM (and
// Super Admin); saving goes through the CR's own update.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { IMPACT_HEADING, impactText, withImpact, type ImpactRow } from "@/lib/cr-impact-ai";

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

describe("CR impact check and its WBS facts", () => {
  const stamp = Date.now();
  let project: { id: string };
  let cr: { id: string };
  let pmUser: { id: string };
  let staffedPmUser: { id: string };
  let person: { id: string };

  beforeAll(async () => {
    project = await prisma.project.create({ data: { name: "[TEST] CR impact AI", contractValue: 50000 } });
    const passwordHash = await bcrypt.hash("test-password-not-used", 10);
    const mk = (tag: string) => prisma.user.create({ data: { email: `test-crimpact-${tag}-${stamp}@example.test`, name: `[TEST] ${tag}`, passwordHash, role: "PM" } });
    pmUser = await mk("pm");
    staffedPmUser = await mk("staffed-pm");
    await prisma.projectMembership.create({ data: { userId: pmUser.id, projectId: project.id, role: "PM" } });
    await prisma.projectMembership.create({
      data: {
        userId: staffedPmUser.id,
        projectId: project.id,
        role: "TEAM_MEMBER",
        permissions: { create: [{ module: "DASHBOARD", access: "READ_FULL" }, { module: "CR_LOG", access: "WRITE" }, { module: "DELIVERY", access: "WRITE" }] },
      },
    });
    person = await prisma.person.create({ data: { name: `[TEST] Dev Rafi ${stamp}` } });
    await prisma.wbsTask.create({ data: { projectId: project.id, wbsNumber: "2.2", title: "Card payment through Stripe", storyPoints: 7, personId: person.id, actualHours: 31 } });
    await prisma.wbsTask.create({ data: { projectId: project.id, wbsNumber: "2.1", title: "Checkout page", storyPoints: 3 } });
    cr = await prisma.changeRequest.create({ data: { projectId: project.id, crCode: "CR-01", title: "Apple Pay at checkout", description: "Client wants Apple Pay." } });
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.auditLog.deleteMany({ where: { projectId: project.id } });
    await prisma.changeRequest.deleteMany({ where: { projectId: project.id } });
    await prisma.wbsTask.deleteMany({ where: { projectId: project.id } });
    await prisma.projectMembership.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.person.delete({ where: { id: person.id } });
    await prisma.user.deleteMany({ where: { id: { in: [pmUser.id, staffedPmUser.id] } } });
  });

  it("gives the project's PM each WBS item's number and title, and nothing else", async () => {
    const { crImpactTasksAction } = await import("@/app/projects/[projectId]/change-requests/cr-actions");
    actAs(pmUser.id);
    const tasks = await crImpactTasksAction(project.id);
    expect(tasks.sort((a, b) => a.wbsNumber.localeCompare(b.wbsNumber))).toEqual([
      { wbsNumber: "2.1", title: "Checkout page" },
      { wbsNumber: "2.2", title: "Card payment through Stripe" },
    ]);
    expect(JSON.stringify(tasks)).not.toMatch(/Rafi|storyPoints|31/);
  });

  it("refuses a PM who is only a Team member here, and everyone while the assistant is off", async () => {
    const { crImpactTasksAction } = await import("@/app/projects/[projectId]/change-requests/cr-actions");
    actAs(staffedPmUser.id);
    await expect(crImpactTasksAction(project.id)).rejects.toThrow(/AI assistant isn't available/);
    vi.stubEnv("AI_ASSISTANT_ENABLED", "");
    actAs(pmUser.id);
    await expect(crImpactTasksAction(project.id)).rejects.toThrow(/AI assistant isn't available/);
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
    actAs(null);
    await expect(crImpactTasksAction(project.id)).rejects.toThrow();
  });

  it("saves the ticked list and the man-days on the CR, replacing a list saved before", async () => {
    const { updateChangeRequest } = await import("@/app/projects/[projectId]/change-requests/cr-actions");
    actAs(pmUser.id);
    const rows: ImpactRow[] = [
      { key: "a", wbsNumber: "2.1", title: "Checkout page", size: "S", change: "Apple Pay button", flags: [], include: true },
      { key: "b", wbsNumber: null, title: "Apple Pay merchant set-up", size: "M", change: "", flags: [], include: true },
    ];
    const save = async (rs: ImpactRow[], days: number) => {
      const before = await prisma.changeRequest.findUniqueOrThrow({ where: { id: cr.id } });
      await updateChangeRequest(cr.id, project.id, { manDaysPlanned: days, description: withImpact(before.description, impactText(rs)) });
      return prisma.changeRequest.findUniqueOrThrow({ where: { id: cr.id } });
    };
    let saved = await save(rows, 4);
    expect(saved.manDaysPlanned).toBe(4);
    expect(saved.description).toBe(`Client wants Apple Pay.\n\n${IMPACT_HEADING}\n- 2.1 Checkout page — S: Apple Pay button\n- New: Apple Pay merchant set-up — M`);
    saved = await save([rows[0]], 1);
    expect(saved.description).toBe(`Client wants Apple Pay.\n\n${IMPACT_HEADING}\n- 2.1 Checkout page — S: Apple Pay button`);
  });
});
