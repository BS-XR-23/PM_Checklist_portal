// Sprint, UAT and CPI reports (step D), against a real database — same
// mocking as tests/staffing-access.integration.test.ts. Closing a sprint
// makes its report and alerts the PM; the PM can make each report on demand;
// a global PM who is only a Team member on the project can't; the CPI
// report's competency multipliers reach only a Super Admin's download.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import bcrypt from "bcryptjs";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import type { SprintReportData } from "@/lib/sprint-report";
import type { UatReportData } from "@/lib/uat-report";
import type { CpiReportData } from "@/lib/cpi-report";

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

describe("project reports", () => {
  const stamp = Date.now();
  let project: { id: string };
  let pmUser: { id: string; name: string };
  let adminUser: { id: string };
  let staffedPmUser: { id: string };
  let techLeadUser: { id: string };
  let competency: { id: string };
  let person: { id: string };
  let s1: { id: string };
  let s2: { id: string };
  let t2: { id: string };
  let release: { id: string };
  let emptyRelease: { id: string };

  beforeAll(async () => {
    project = await prisma.project.create({ data: { name: "[TEST] Reports", contractValue: 10000 } });
    const passwordHash = await bcrypt.hash("test-password-not-used", 10);
    const mk = (tag: string, role: "PM" | "ADMIN") => prisma.user.create({ data: { email: `test-rep-${tag}-${stamp}@example.test`, name: `[TEST] ${tag}`, passwordHash, role } });
    pmUser = await mk("pm", "PM");
    adminUser = await mk("admin", "ADMIN");
    staffedPmUser = await mk("staffed-pm", "PM");
    await prisma.projectMembership.create({ data: { userId: pmUser.id, projectId: project.id, role: "PM" } });
    // A global PM who is a Team member here, writing the PM checklist.
    await prisma.projectMembership.create({
      data: {
        userId: staffedPmUser.id,
        projectId: project.id,
        role: "TEAM_MEMBER",
        permissions: { create: [{ module: "DASHBOARD", access: "READ_FULL" }, { module: "PM_CHECKLIST", access: "WRITE" }, { module: "DELIVERY", access: "READ_FULL" }] },
      },
    });

    // A Tech Lead with the starting areas: Read full on the Dashboard, Milestones Read limited (decision 5).
    const { TECH_LEAD_PERMISSIONS } = await import("@/lib/rbac-core");
    techLeadUser = await prisma.user.create({ data: { email: `test-rep-tl-${stamp}@example.test`, name: "[TEST] tl", passwordHash: "", role: "TEAM_MEMBER" } });
    await prisma.projectMembership.create({
      data: { userId: techLeadUser.id, projectId: project.id, role: "TEAM_MEMBER", accessRole: "TECH_LEAD", permissions: { create: TECH_LEAD_PERMISSIONS } },
    });

    competency = await prisma.competency.create({ data: { level: `[TEST] Reports ${stamp}`, multiplier: 1.25 } });
    person = await prisma.person.create({ data: { name: "[TEST] Report dev", competencyId: competency.id } });
    const milestone = await prisma.milestone.create({ data: { projectId: project.id, name: "[TEST] M1" } });

    s1 = await prisma.sprint.create({ data: { projectId: project.id, name: "Sprint 1", startDate: new Date("2026-11-01"), endDate: new Date("2026-11-12"), goal: "ship sign-in", startedAt: new Date() } });
    s2 = await prisma.sprint.create({ data: { projectId: project.id, name: "Sprint 2", startDate: new Date("2026-11-15"), endDate: new Date("2026-11-26"), goal: "search" } });
    await prisma.wbsTask.create({ data: { projectId: project.id, wbsNumber: "1", title: "Login", storyPoints: 5, sprintId: s1.id, pctComplete: 1, actualHours: 16, competencyMultiplier: 1.25, milestoneId: milestone.id } });
    t2 = await prisma.wbsTask.create({ data: { projectId: project.id, wbsNumber: "2", title: "Profile", storyPoints: 3, sprintId: s1.id, pctComplete: 0.5, actualHours: 8 } });
    await prisma.wbsTask.create({ data: { projectId: project.id, wbsNumber: "3", title: "Search", storyPoints: 8, sprintId: s2.id } });
    await prisma.sprintAllocation.create({ data: { sprintId: s1.id, personId: person.id, allocationPct: 1, jiraHours: 70 } });

    release = await prisma.release.create({ data: { projectId: project.id, version: "1.0", name: "Beta" } });
    emptyRelease = await prisma.release.create({ data: { projectId: project.id, version: "2.0", name: "GA" } });
    const failed = await prisma.uatCase.create({ data: { projectId: project.id, releaseId: release.id, code: "U2", title: "Reset password", status: "FAILED" } });
    await prisma.uatCase.create({ data: { projectId: project.id, releaseId: release.id, code: "U1", title: "Sign in", status: "PASSED" } });
    await prisma.uatDefect.create({ data: { projectId: project.id, releaseId: release.id, uatCaseId: failed.id, code: "D1", title: "Reset email never arrives", severity: "Critical", status: "Open" } });
  });

  afterAll(async () => {
    const users = [pmUser.id, adminUser.id, staffedPmUser.id, techLeadUser.id];
    await prisma.notification.deleteMany({ where: { userId: { in: users } } });
    await prisma.wbsTask.deleteMany({ where: { projectId: project.id } });
    await prisma.sprint.deleteMany({ where: { projectId: project.id } });
    await prisma.projectMembership.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    if (person) await prisma.person.delete({ where: { id: person.id } });
    if (competency) await prisma.competency.delete({ where: { id: competency.id } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });

  it("closing a sprint makes its report and alerts the PM", async () => {
    const { closeSprintWithMoves } = await import("@/app/projects/[projectId]/delivery/delivery-actions");
    actAs(pmUser.id);
    await closeSprintWithMoves(s1.id, project.id, [{ taskId: t2.id, targetSprintId: s2.id }]);

    const report = await prisma.projectReport.findFirstOrThrow({ where: { projectId: project.id, kind: "SPRINT" } });
    expect(report.trigger).toBe("sprint-close");
    expect(report.createdBy).toBe("PM Portal (automatic)");
    const d = report.data as unknown as SprintReportData;
    expect(d.preparedBy).toBe(pmUser.name);
    expect(d.completed).toEqual([{ wbsNumber: "1", title: "Login", milestone: "[TEST] M1", storyPoints: 5 }]);
    expect(d.carryOver.map((t) => [t.wbsNumber, t.movedTo])).toEqual([["2", "Sprint 2"]]);
    expect(d.velocity).toMatchObject({ plannedPoints: 8, earnedPoints: 5, completionRate: 50 });
    expect(d.plan?.name).toBe("Sprint 2");
    expect(d.plan?.tasks.map((t) => t.wbsNumber)).toEqual(["2", "3"]);
    expect(d.summary).toContain("Sprint 1 set out to ship sign-in.");

    const alert = await prisma.notification.findFirst({ where: { userId: pmUser.id, type: "REPORT_READY" } });
    expect(alert?.href).toBe(`/projects/${project.id}/reports`);
  });

  it("the PM makes a sprint report with the client's feedback, or a plan for a sprint not started", async () => {
    const { generateSprintReportAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    actAs(pmUser.id);
    const { id } = await generateSprintReportAction(project.id, { sprintId: s1.id, pmNote: "", feedback: "  Happy with sign-in.  ", meetingLink: "https://meet.example/s1" });
    const d = (await prisma.projectReport.findUniqueOrThrow({ where: { id } })).data as unknown as SprintReportData;
    expect(d.feedback).toBe("Happy with sign-in.");
    expect(d.preparedBy).toBe(pmUser.name);

    const plan = await generateSprintReportAction(project.id, { sprintId: s2.id, pmNote: "", feedback: "", meetingLink: "" });
    const row = await prisma.projectReport.findUniqueOrThrow({ where: { id: plan.id } });
    expect(row.title).toBe("Sprint 2 plan");
    expect((row.data as unknown as SprintReportData).planOnly).toBe(true);

    await expect(generateSprintReportAction(project.id, { sprintId: s1.id, pmNote: "", feedback: "", meetingLink: "javascript:alert(1)" })).rejects.toThrow(/http/);
  });

  it("a global PM who is only a Team member here can't make or download reports", async () => {
    const { generateCpiReportAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    const { GET } = await import("@/app/api/projects/[projectId]/project-reports/[reportId]/route");
    actAs(staffedPmUser.id);
    await expect(generateCpiReportAction(project.id)).rejects.toThrow(/project's PM/);
    const report = await prisma.projectReport.findFirstOrThrow({ where: { projectId: project.id } });
    const res = await GET(new Request("http://localhost"), { params: Promise.resolve({ projectId: project.id, reportId: report.id }) });
    expect(res.status).toBe(404);
  });

  it("the UAT report counts a release's cases and blockers, and refuses an empty scope", async () => {
    const { generateUatReportAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    actAs(pmUser.id);
    const { id } = await generateUatReportAction(project.id, { releaseId: release.id });
    const row = await prisma.projectReport.findUniqueOrThrow({ where: { id } });
    expect(row.title).toBe("Release 1.0 — Beta");
    const d = row.data as unknown as UatReportData;
    expect(d.cases).toHaveLength(2);
    expect(d.defects[0]).toMatchObject({ code: "D1", caseCode: "U2", severity: "Critical" });
    expect(d.signoffs).toEqual([{ release: "1.0 — Beta", status: "Pending", date: null, feedback: null }]);

    await expect(generateUatReportAction(project.id, { releaseId: emptyRelease.id })).rejects.toThrow(/no UAT cases/);
  });

  it("the CPI report covers started sprints, and only a Super Admin's copy has the multipliers", async () => {
    const { generateCpiReportAction } = await import("@/app/projects/[projectId]/reports/report-actions");
    const { GET } = await import("@/app/api/projects/[projectId]/project-reports/[reportId]/route");
    actAs(pmUser.id);
    const { id } = await generateCpiReportAction(project.id);
    const d = (await prisma.projectReport.findUniqueOrThrow({ where: { id } })).data as unknown as CpiReportData;
    expect(d.sprints.map((s) => s.name)).toEqual(["Sprint 1"]);
    const [sprint] = d.sprints;
    expect(sprint).toMatchObject({ status: "Closed", pv: 8, ev: 5, workingDays: 10 });
    // AC = (16 h ÷ 8 × 1.25) + (8 h ÷ 8 × 1) = 3.5 man-days.
    expect(sprint.ac).toBeCloseTo(3.5);
    expect(sprint.people).toEqual([{ name: "[TEST] Report dev", multiplier: 1.25, engagement: 1, hours: 70 }]);

    const download = async () => {
      const res = await GET(new Request("http://localhost"), { params: Promise.resolve({ projectId: project.id, reportId: id }) });
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("spreadsheetml");
      return XLSX.read(Buffer.from(await res.arrayBuffer()), { type: "buffer" }).SheetNames;
    };
    expect(await download()).toEqual(["Guide", "Sprint CPI", "WBS"]);
    actAs(adminUser.id);
    expect(await download()).toEqual(["Guide", "Sprint CPI", "WBS", "Config"]);
  });

  it("the PM can delete a report", async () => {
    const { deleteProjectReport } = await import("@/app/projects/[projectId]/reports/report-actions");
    actAs(pmUser.id);
    const report = await prisma.projectReport.findFirstOrThrow({ where: { projectId: project.id, kind: "UAT" } });
    await deleteProjectReport(report.id);
    expect(await prisma.projectReport.findUnique({ where: { id: report.id } })).toBeNull();
  });

  it("only people who see the contract on Milestones & Payments may download the closing report (decision 5)", async () => {
    const { seesProjectMoney } = await import("@/lib/report-guard");
    const { getModuleAccess } = await import("@/lib/rbac");
    actAs(pmUser.id);
    expect(await seesProjectMoney(project.id)).toBe(true);
    actAs(adminUser.id);
    expect(await seesProjectMoney(project.id)).toBe(true);
    // Read full on the Dashboard isn't enough without the Milestones money.
    actAs(techLeadUser.id);
    expect(await getModuleAccess(project.id, "DASHBOARD")).toBe("READ_FULL");
    expect(await seesProjectMoney(project.id)).toBe(false);
    actAs(staffedPmUser.id);
    expect(await seesProjectMoney(project.id)).toBe(false);
  });
});
