// AI draft of the sprint report note (plan section 8, item 2), against a real
// database — same mocking as tests/project-reports.integration.test.ts. The
// facts the in-browser model sees reach only the project's PM and Super
// Admin, and carry task titles only.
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

describe("sprint note facts for the AI draft", () => {
  const stamp = Date.now();
  let project: { id: string };
  let pmUser: { id: string };
  let staffedPmUser: { id: string };
  let s1: { id: string };

  beforeAll(async () => {
    project = await prisma.project.create({ data: { name: "[TEST] Sprint note AI", contractValue: 50000 } });
    const passwordHash = await bcrypt.hash("test-password-not-used", 10);
    const mk = (tag: string) => prisma.user.create({ data: { email: `test-note-${tag}-${stamp}@example.test`, name: `[TEST] ${tag}`, passwordHash, role: "PM" } });
    pmUser = await mk("pm");
    staffedPmUser = await mk("staffed-pm");
    await prisma.projectMembership.create({ data: { userId: pmUser.id, projectId: project.id, role: "PM" } });
    await prisma.projectMembership.create({
      data: {
        userId: staffedPmUser.id,
        projectId: project.id,
        role: "TEAM_MEMBER",
        permissions: { create: [{ module: "DASHBOARD", access: "READ_FULL" }, { module: "PM_CHECKLIST", access: "WRITE" }, { module: "DELIVERY", access: "WRITE" }] },
      },
    });
    s1 = await prisma.sprint.create({ data: { projectId: project.id, name: "Sprint 1", startDate: new Date("2026-11-01"), endDate: new Date("2026-11-12"), goal: "sign-in", startedAt: new Date() } });
    const s2 = await prisma.sprint.create({ data: { projectId: project.id, name: "Sprint 2", startDate: new Date("2026-11-15"), endDate: new Date("2026-11-26") } });
    await prisma.wbsTask.create({ data: { projectId: project.id, wbsNumber: "1", title: "Login", storyPoints: 5, sprintId: s1.id, pctComplete: 1 } });
    await prisma.wbsTask.create({ data: { projectId: project.id, wbsNumber: "2", title: "Profile", storyPoints: 3, sprintId: s1.id, pctComplete: 0.5 } });
    await prisma.wbsTask.create({ data: { projectId: project.id, wbsNumber: "3", title: "Payments", storyPoints: 8, sprintId: s2.id } });
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.wbsTask.deleteMany({ where: { projectId: project.id } });
    await prisma.sprint.deleteMany({ where: { projectId: project.id } });
    await prisma.projectMembership.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.deleteMany({ where: { id: { in: [pmUser.id, staffedPmUser.id] } } });
  });

  it("gives the project's PM the delivered and next titles, nothing else", async () => {
    const { sprintNoteFactsAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    actAs(pmUser.id);
    const f = await sprintNoteFactsAction(project.id, s1.id);
    expect(f).toMatchObject({
      projectName: "[TEST] Sprint note AI",
      sprintName: "Sprint 1",
      goal: "sign-in",
      planOnly: false,
      closed: false,
      completed: [{ title: "Login", milestone: null }],
      next: { name: "Sprint 2", goal: null, tasks: ["Payments"] },
    });
    // No points, no money, no carry-over for the model to misstate.
    expect(JSON.stringify(f)).not.toMatch(/storyPoints|50000|Profile/);
  });

  it("refuses a PM who is only a Team member here", async () => {
    const { sprintNoteFactsAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    actAs(staffedPmUser.id);
    await expect(sprintNoteFactsAction(project.id, s1.id)).rejects.toThrow(/Only the project's PM/);
  });

  it("refuses everyone while the AI assistant is off", async () => {
    const { sprintNoteFactsAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    vi.stubEnv("AI_ASSISTANT_ENABLED", "");
    actAs(pmUser.id);
    await expect(sprintNoteFactsAction(project.id, s1.id)).rejects.toThrow(/AI assistant isn't available/);
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  it("refuses a sprint from another project", async () => {
    const { sprintNoteFactsAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    actAs(pmUser.id);
    const other = await prisma.project.create({ data: { name: "[TEST] Other", contractValue: 1 } });
    try {
      await expect(sprintNoteFactsAction(other.id, s1.id)).rejects.toThrow();
    } finally {
      await prisma.project.delete({ where: { id: other.id } });
    }
  });
});
