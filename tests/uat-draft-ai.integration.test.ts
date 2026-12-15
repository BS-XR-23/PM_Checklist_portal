// AI-drafted UAT test cases (plan section 8, item 3), against a real
// database — same mocking as tests/srs-wbs.integration.test.ts. Only the
// project's PM (and Super Admin) can save a draft; saving twice doesn't
// double the register; a release or milestone from another project is
// refused or dropped.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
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

describe("Draft UAT cases with AI", () => {
  const stamp = Date.now();
  let project: { id: string };
  let otherProject: { id: string };
  let release: { id: string };
  let otherRelease: { id: string };
  let milestone: { id: string };
  let otherMilestone: { id: string };
  let pmUser: { id: string };
  let otherPmUser: { id: string };
  let adminUser: { id: string };

  const draftCase = (title: string, extra: Partial<{ milestoneId: string | null; priority: "High" | "Medium" | "Low" }> = {}) => ({
    title,
    scenario: "WBS task: 1.1 Book a slot",
    preconditions: "Patient is logged in",
    steps: "1. Open Book\n2. Pick a free slot\n3. Tap Confirm",
    expectedResult: "The booking is confirmed.",
    priority: extra.priority ?? ("High" as const),
    milestoneId: extra.milestoneId ?? null,
  });

  beforeAll(async () => {
    project = await prisma.project.create({ data: { name: "[TEST] UAT draft", contractValue: 1000 } });
    otherProject = await prisma.project.create({ data: { name: "[TEST] UAT draft other", contractValue: 1000 } });
    release = await prisma.release.create({ data: { projectId: project.id, version: "1.0", name: "First" } });
    otherRelease = await prisma.release.create({ data: { projectId: otherProject.id, version: "9.0", name: "Other" } });
    milestone = await prisma.milestone.create({ data: { projectId: project.id, name: "M1" } });
    otherMilestone = await prisma.milestone.create({ data: { projectId: otherProject.id, name: "Other M" } });
    const passwordHash = await bcrypt.hash("test-password-not-used", 10);
    const mk = (tag: string, role: "PM" | "ADMIN") => prisma.user.create({ data: { email: `test-uatai-${tag}-${stamp}@example.test`, name: `[TEST] ${tag}`, passwordHash, role } });
    pmUser = await mk("pm", "PM");
    otherPmUser = await mk("other-pm", "PM");
    adminUser = await mk("admin", "ADMIN");
    await prisma.projectMembership.create({ data: { userId: pmUser.id, projectId: project.id, role: "PM" } });
    // A global PM staffed here as a Team member, even with UAT write access.
    await prisma.projectMembership.create({
      data: {
        userId: otherPmUser.id,
        projectId: project.id,
        role: "TEAM_MEMBER",
        permissions: { create: [{ module: "DASHBOARD", access: "READ_FULL" }, { module: "UAT", access: "WRITE" }] },
      },
    });
    await prisma.uatCase.create({ data: { projectId: project.id, title: "Cancel a booking" } });
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  afterEach(() => {
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    const projects = [project.id, otherProject.id];
    await prisma.auditLog.deleteMany({ where: { projectId: { in: projects } } });
    await prisma.uatCase.deleteMany({ where: { projectId: { in: projects } } });
    await prisma.release.deleteMany({ where: { projectId: { in: projects } } });
    await prisma.milestone.deleteMany({ where: { projectId: { in: projects } } });
    await prisma.projectMembership.deleteMany({ where: { projectId: { in: projects } } });
    await prisma.project.deleteMany({ where: { id: { in: projects } } });
    await prisma.user.deleteMany({ where: { id: { in: [pmUser.id, otherPmUser.id, adminUser.id] } } });
  });

  it("the project's PM saves cases in order, skipping titles already in the register", async () => {
    const { saveDraftUatCases } = await import("@/app/projects/[projectId]/delivery/uat/draft/actions");
    actAs(pmUser.id);
    const r = await saveDraftUatCases(project.id, {
      releaseId: release.id,
      cases: [
        draftCase("Book a free slot", { milestoneId: milestone.id }),
        draftCase("cancel a booking"),
        draftCase("Booking a taken slot is refused", { milestoneId: otherMilestone.id, priority: "Medium" }),
      ],
    });
    expect(r).toEqual({ created: 2, skipped: 1 });
    const saved = await prisma.uatCase.findMany({ where: { projectId: project.id, releaseId: release.id }, orderBy: { createdAt: "asc" } });
    expect(saved.map((c) => [c.title, c.priority, c.status, c.milestoneId])).toEqual([
      ["Book a free slot", "High", "NOT_STARTED", milestone.id],
      // A milestone from another project is dropped, not linked.
      ["Booking a taken slot is refused", "Medium", "NOT_STARTED", null],
    ]);
    expect(saved[0].steps).toBe("1. Open Book\n2. Pick a free slot\n3. Tap Confirm");
    expect(saved[0].scenario).toBe("WBS task: 1.1 Book a slot");
    expect(saved[0].preconditions).toBe("Patient is logged in");
    const audit = await prisma.auditLog.findFirst({ where: { projectId: project.id, entityType: "UatCase" } });
    expect(audit?.summary).toBe("Saved 2 UAT cases from an AI draft (skipped 1 already in the register)");

    expect(await saveDraftUatCases(project.id, { releaseId: null, cases: [draftCase("Book a free slot")] })).toEqual({ created: 0, skipped: 1 });
  });

  it("refuses a release from another project", async () => {
    const { saveDraftUatCases } = await import("@/app/projects/[projectId]/delivery/uat/draft/actions");
    actAs(pmUser.id);
    await expect(saveDraftUatCases(project.id, { releaseId: otherRelease.id, cases: [draftCase("Pay for a booking")] })).rejects.toThrow(/release isn't on this project/);
  });

  it("Super Admin can save too", async () => {
    const { saveDraftUatCases } = await import("@/app/projects/[projectId]/delivery/uat/draft/actions");
    actAs(adminUser.id);
    expect(await saveDraftUatCases(project.id, { releaseId: null, cases: [draftCase("Admin case")] })).toEqual({ created: 1, skipped: 0 });
  });

  it("a PM who is only a Team member here can't, even with UAT write access", async () => {
    const { saveDraftUatCases } = await import("@/app/projects/[projectId]/delivery/uat/draft/actions");
    actAs(otherPmUser.id);
    await expect(saveDraftUatCases(project.id, { releaseId: null, cases: [draftCase("X")] })).rejects.toThrow(/Only the project's PM/);
  });

  it("nobody can while the assistant is turned off", async () => {
    const { saveDraftUatCases } = await import("@/app/projects/[projectId]/delivery/uat/draft/actions");
    vi.stubEnv("AI_ASSISTANT_ENABLED", "");
    actAs(pmUser.id);
    await expect(saveDraftUatCases(project.id, { releaseId: null, cases: [draftCase("X")] })).rejects.toThrow(/Only the project's PM/);
  });

  it("rejects bad input", async () => {
    const { saveDraftUatCases } = await import("@/app/projects/[projectId]/delivery/uat/draft/actions");
    actAs(pmUser.id);
    await expect(saveDraftUatCases(project.id, { releaseId: null, cases: [] })).rejects.toThrow();
    await expect(saveDraftUatCases(project.id, { releaseId: null, cases: [draftCase(" ")] })).rejects.toThrow();
    await expect(
      saveDraftUatCases(project.id, { releaseId: null, cases: [{ ...draftCase("Y"), priority: "Critical" as unknown as "High" }] })
    ).rejects.toThrow();
  });

  it("the page is not found for others", async () => {
    const { default: Page } = await import("@/app/projects/[projectId]/delivery/uat/draft/page");
    actAs(otherPmUser.id);
    await expect(Page({ params: { projectId: project.id } })).rejects.toThrow("NOT_FOUND");
  });
});
