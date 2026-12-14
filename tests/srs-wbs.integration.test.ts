// SRS to WBS (plan section 8), against a real database — same mocking as
// tests/project-reports.integration.test.ts. Only the project's PM (and Super
// Admin) can save an AI draft; saving twice doesn't double the WBS; the
// assistant is off unless the server turns it on.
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

describe("SRS to WBS", () => {
  const stamp = Date.now();
  let project: { id: string };
  let pmUser: { id: string };
  let otherPmUser: { id: string };
  let adminUser: { id: string };

  const rows = [
    { wbsNumber: "1.1.1", title: "Booking: Book a slot", storyPoints: 1 },
    { wbsNumber: "1.1.2", title: "Booking: Pay online", storyPoints: 6 },
  ];

  beforeAll(async () => {
    project = await prisma.project.create({ data: { name: "[TEST] SRS to WBS", contractValue: 1000 } });
    const passwordHash = await bcrypt.hash("test-password-not-used", 10);
    const mk = (tag: string, role: "PM" | "ADMIN") => prisma.user.create({ data: { email: `test-srs-${tag}-${stamp}@example.test`, name: `[TEST] ${tag}`, passwordHash, role } });
    pmUser = await mk("pm", "PM");
    otherPmUser = await mk("other-pm", "PM");
    adminUser = await mk("admin", "ADMIN");
    await prisma.projectMembership.create({ data: { userId: pmUser.id, projectId: project.id, role: "PM" } });
    // A global PM staffed here as a Team member, even with Delivery write access.
    await prisma.projectMembership.create({
      data: {
        userId: otherPmUser.id,
        projectId: project.id,
        role: "TEAM_MEMBER",
        permissions: { create: [{ module: "DASHBOARD", access: "READ_FULL" }, { module: "DELIVERY", access: "WRITE" }] },
      },
    });
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  afterEach(() => {
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    const users = [pmUser.id, otherPmUser.id, adminUser.id];
    await prisma.auditLog.deleteMany({ where: { projectId: project.id } });
    await prisma.wbsTask.deleteMany({ where: { projectId: project.id } });
    await prisma.projectMembership.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("the project's PM saves the draft, and saving again skips what's already there", async () => {
    const { saveDraftWbs } = await import("@/app/projects/[projectId]/delivery/srs-to-wbs/actions");
    actAs(pmUser.id);
    expect(await saveDraftWbs(project.id, rows, "Clinic SRS.docx")).toEqual({ created: 2, skipped: 0 });
    expect(await saveDraftWbs(project.id, [...rows, { wbsNumber: "1.2.1", title: "Reminders: SMS", storyPoints: 1 }], "Clinic SRS.docx")).toEqual({ created: 1, skipped: 2 });
    const tasks = await prisma.wbsTask.findMany({ where: { projectId: project.id }, orderBy: { wbsNumber: "asc" } });
    expect(tasks.map((t) => [t.wbsNumber, t.title, t.storyPoints])).toEqual([
      ["1.1.1", "Booking: Book a slot", 1],
      ["1.1.2", "Booking: Pay online", 6],
      ["1.2.1", "Reminders: SMS", 1],
    ]);
    const audit = await prisma.auditLog.findFirst({ where: { projectId: project.id, entityType: "WbsTask" }, orderBy: { createdAt: "asc" } });
    expect(audit?.summary).toBe("Saved 2 WBS tasks from an AI draft of Clinic SRS.docx");
  });

  it("Super Admin can save too", async () => {
    const { saveDraftWbs } = await import("@/app/projects/[projectId]/delivery/srs-to-wbs/actions");
    actAs(adminUser.id);
    expect(await saveDraftWbs(project.id, [{ wbsNumber: "9.1.1", title: "Admin row", storyPoints: 2 }], "x")).toEqual({ created: 1, skipped: 0 });
  });

  it("a PM who is only a Team member here can't, even with Delivery write access", async () => {
    const { saveDraftWbs } = await import("@/app/projects/[projectId]/delivery/srs-to-wbs/actions");
    actAs(otherPmUser.id);
    await expect(saveDraftWbs(project.id, rows, "x")).rejects.toThrow(/Only the project's PM/);
  });

  it("nobody can while the assistant is turned off", async () => {
    const { saveDraftWbs } = await import("@/app/projects/[projectId]/delivery/srs-to-wbs/actions");
    vi.stubEnv("AI_ASSISTANT_ENABLED", "");
    actAs(pmUser.id);
    await expect(saveDraftWbs(project.id, rows, "x")).rejects.toThrow(/Only the project's PM/);
  });

  it("rejects bad rows", async () => {
    const { saveDraftWbs } = await import("@/app/projects/[projectId]/delivery/srs-to-wbs/actions");
    actAs(pmUser.id);
    await expect(saveDraftWbs(project.id, [], "x")).rejects.toThrow();
    await expect(saveDraftWbs(project.id, [{ wbsNumber: "1", title: " ", storyPoints: 1 }], "x")).rejects.toThrow();
    await expect(saveDraftWbs(project.id, [{ wbsNumber: "1", title: "ok", storyPoints: -1 }], "x")).rejects.toThrow();
  });

  it("the page is not found for others", async () => {
    const { default: Page } = await import("@/app/projects/[projectId]/delivery/srs-to-wbs/page");
    actAs(otherPmUser.id);
    await expect(Page({ params: { projectId: project.id } })).rejects.toThrow("NOT_FOUND");
    // (That the PM gets the page is checked on a running server: vitest here doesn't compile JSX.)
  });
});
