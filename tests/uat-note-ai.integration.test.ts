// The UAT report's note on blockers and risks (plan section 8, item 4),
// against a real database — same mocking as sprint-note-ai.integration.test.ts.
// The note is stored with the report and printed in it; the facts the AI
// model reads go only to the project's PM (and Super Admin), and carry no
// owner names.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import bcrypt from "bcryptjs";
import PizZip from "pizzip";
import { prisma } from "@/lib/prisma";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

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

describe("UAT report note and its AI facts", () => {
  const stamp = Date.now();
  let project: { id: string };
  let release: { id: string };
  let pmUser: { id: string };
  let staffedPmUser: { id: string };
  let owner: { id: string };

  beforeAll(async () => {
    project = await prisma.project.create({ data: { name: "[TEST] UAT note AI", contractValue: 50000 } });
    release = await prisma.release.create({ data: { projectId: project.id, version: "2.0", name: "2.0" } });
    const passwordHash = await bcrypt.hash("test-password-not-used", 10);
    const mk = (tag: string) => prisma.user.create({ data: { email: `test-uatnote-${tag}-${stamp}@example.test`, name: `[TEST] ${tag}`, passwordHash, role: "PM" } });
    pmUser = await mk("pm");
    staffedPmUser = await mk("staffed-pm");
    await prisma.projectMembership.create({ data: { userId: pmUser.id, projectId: project.id, role: "PM" } });
    await prisma.projectMembership.create({
      data: {
        userId: staffedPmUser.id,
        projectId: project.id,
        role: "TEAM_MEMBER",
        permissions: { create: [{ module: "DASHBOARD", access: "READ_FULL" }, { module: "PM_CHECKLIST", access: "WRITE" }, { module: "UAT", access: "WRITE" }] },
      },
    });
    owner = await prisma.person.create({ data: { name: `[TEST] Owner Rafi ${stamp}` } });
    const failed = await prisma.uatCase.create({ data: { projectId: project.id, releaseId: release.id, code: "U1", title: "Pay by card", status: "FAILED" } });
    await prisma.uatCase.create({ data: { projectId: project.id, releaseId: release.id, code: "U2", title: "Book a slot", status: "PASSED" } });
    await prisma.uatCase.create({ data: { projectId: project.id, releaseId: release.id, code: "U3", title: "Get a receipt", status: "NOT_STARTED" } });
    await prisma.uatDefect.create({
      data: { projectId: project.id, releaseId: release.id, uatCaseId: failed.id, code: "D1", title: "Card payment times out", severity: "Critical", status: "Open", ownerPersonId: owner.id, targetFixDate: new Date("2026-12-18") },
    });
    await prisma.uatDefect.create({ data: { projectId: project.id, releaseId: release.id, code: "D2", title: "Old typo", severity: "Low", status: "Closed" } });
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.auditLog.deleteMany({ where: { projectId: project.id } });
    await prisma.projectReport.deleteMany({ where: { projectId: project.id } });
    await prisma.uatDefect.deleteMany({ where: { projectId: project.id } });
    await prisma.uatCase.deleteMany({ where: { projectId: project.id } });
    await prisma.release.deleteMany({ where: { projectId: project.id } });
    await prisma.projectMembership.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.person.delete({ where: { id: owner.id } });
    await prisma.user.deleteMany({ where: { id: { in: [pmUser.id, staffedPmUser.id] } } });
  });

  it("gives the project's PM the counts and open defects, without owners or closed defects", async () => {
    const { uatNoteFactsAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    actAs(pmUser.id);
    const f = await uatNoteFactsAction(project.id, release.id);
    expect(f).toMatchObject({
      scope: "Release 2.0",
      signoff: "2.0: Pending",
      cases: { total: 3, passed: 1, failed: 1, blocked: 0, notRun: 1, passRate: 50 },
      openBySeverity: "1 Critical",
      openDefects: [{ code: "D1", title: "Card payment times out", severity: "Critical", status: "Open", fixDue: "18 Dec 2026" }],
      failedCases: ["U1 Pay by card"],
    });
    expect(JSON.stringify(f)).not.toMatch(/Rafi|Old typo|50000/);
  });

  it("refuses a PM who is only a Team member here, and everyone while the assistant is off", async () => {
    const { uatNoteFactsAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    actAs(staffedPmUser.id);
    await expect(uatNoteFactsAction(project.id, release.id)).rejects.toThrow(/Only the project's PM/);
    vi.stubEnv("AI_ASSISTANT_ENABLED", "");
    actAs(pmUser.id);
    await expect(uatNoteFactsAction(project.id, release.id)).rejects.toThrow(/AI assistant isn't available/);
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  it("stores the PM's note with the UAT report and prints it", async () => {
    const { generateUatReportAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    const { renderProjectReport } = await import("@/lib/project-reports");
    actAs(pmUser.id);
    const note = "Sign-off waits on D1: card payment times out, with a fix due on 18 Dec 2026.";
    const { id } = await generateUatReportAction(project.id, { releaseId: release.id, pmNote: `  ${note}  ` });
    const stored = await prisma.projectReport.findUniqueOrThrow({ where: { id } });
    expect((stored.data as { pmNote: string | null }).pmNote).toBe(note);
    const doc = new PizZip(renderProjectReport(stored, asRole("PM")).body).file("word/document.xml")!.asText();
    expect(doc).toContain(note);

    const { id: plain } = await generateUatReportAction(project.id, { releaseId: release.id });
    expect((await prisma.projectReport.findUniqueOrThrow({ where: { id: plain } })).data).toMatchObject({ pmNote: null });
    await expect(generateUatReportAction(project.id, { releaseId: release.id, pmNote: "x".repeat(3001) })).rejects.toThrow(/under 3,000/);
  });
});
