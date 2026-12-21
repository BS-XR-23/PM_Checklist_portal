import { describe, it, expect } from "vitest";
import PizZip from "pizzip";
import { buildClosingReportDocx, closingGaps, closingReportBody, closingReportFileName, scheduleVarianceDays, type ClosingReportData } from "./closing-report";

const data: ClosingReportData = {
  version: 1,
  generatedAt: "2027-03-10T10:00:00.000Z",
  project: { name: "Acme & Co VR", client: "Acme", pms: ["Rina"], projectType: "VR", practiceArea: "XR", technology: "Unity" },
  schedule: { plannedStart: "2026-11-01T00:00:00.000Z", plannedEnd: "2027-03-01T00:00:00.000Z", actualStart: "2026-11-03T00:00:00.000Z", actualEnd: "2027-03-08T00:00:00.000Z", varianceDays: 7 },
  scope: { tasks: 40, tasksDone: 38, plannedPoints: 120, deliveredPoints: 114, crsApproved: 2, crManDays: 9 },
  milestones: [{ name: "Beta", planned: "2027-01-15T00:00:00.000Z", actual: "2027-01-20T00:00:00.000Z", status: "COMPLETED", signoff: "Signed", paymentPct: 0.3, invoice: "Paid" }],
  money: { currency: "USD", contractValue: 50000, invoiced: 10000, collected: 35000, outstanding: 5000 },
  delivery: { sprints: 8, finalSpi: 0.95, effortIndex: 1.02, rag: "GREEN" },
  releases: [{ version: "1.0.0", name: "Launch", type: "PRODUCTION", date: "2027-03-05T00:00:00.000Z", deployment: "Deployed", uatSignoff: "Signed" }],
  uat: { cases: 20, passed: 18, failed: 1, notRun: 1, defects: 6, openDefects: 1, criticalDefects: 0 },
  risks: { raised: 5, realised: [{ type: "Issue", description: "Vendor API late", status: "Closed" }], stillOpen: 0 },
  team: [{ name: "Rafi Ahmed", role: "Lead Engineer" }],
  qms: { total: 45, done: 40, pct: 40 / 45, evidenceMissing: 2 },
  closingChecklist: [{ text: "Send the Project Closure Report", status: "IN_PROGRESS", date: null }],
  lessons: [],
  internalLessons: 0,
  closure: { summary: "Delivered the VR training app.", satisfaction: "4.5 / 5", certificateLink: null },
};

describe("scheduleVarianceDays", () => {
  it("counts whole days late or early", () => {
    expect(scheduleVarianceDays(new Date(2027, 2, 1), new Date(2027, 2, 8, 15))).toBe(7);
    expect(scheduleVarianceDays(new Date(2027, 2, 8), new Date(2027, 2, 1))).toBe(-7);
    expect(scheduleVarianceDays(null, new Date())).toBeNull();
  });
});

describe("closingReportBody", () => {
  const xml = closingReportBody(data);
  it("covers every section", () => {
    for (const s of ["Project Closure Report", "Summary", "Schedule", "Scope and delivery", "Milestones and client sign-off", "Commercials", "Releases", "UAT", "Risks and issues", "Team", "Quality (QMS)", "Closing checklist", "Customer satisfaction", "Lessons learned", "Completion certificate"])
      expect(xml).toContain(s);
  });
  it("shows the numbers people check", () => {
    expect(xml).toContain("7 days late");
    expect(xml).toContain("38 of 40");
    expect(xml).toContain("USD 50,000");
    expect(xml).toContain("USD 35,000");
    expect(xml).toContain("40 of 45 QMS criteria met (89%)");
    expect(xml).toContain("Acme &amp; Co VR");
  });
  it("flags what the closure form still needs", () => {
    expect(xml).toContain("Lessons learned not recorded yet.");
    expect(xml).toContain("Not received yet.");
  });
});

describe("lessons", () => {
  it("prints each with its tags, and never an internal one", () => {
    const xml = closingReportBody({ ...data, lessons: [{ text: "Test on the headset weekly", tags: "Technical, Process" }], internalLessons: 1 });
    expect(xml).toContain("Test on the headset weekly (Technical, Process)");
    expect(xml).not.toContain("Lessons learned not recorded yet.");
  });
  it("counts an internal lesson as recorded", () => {
    expect(closingGaps({ ...data, internalLessons: 1 })).not.toContain("lessons learned");
  });
});

describe("closingGaps", () => {
  it("lists what's missing before sending", () => {
    expect(closingGaps(data)).toEqual(["lessons learned", "the completion certificate link", "1 open UAT defect(s)", "payments not yet collected"]);
  });
});

describe("file", () => {
  it("is a valid docx with a sensible name", () => {
    const zip = new PizZip(buildClosingReportDocx(data));
    expect(zip.file("word/document.xml")!.asText()).toContain("Project Closure Report");
    expect(closingReportFileName(data.project.name, data.generatedAt)).toBe("Acme-Co-VR-Closure-Report-2027-03-10.docx");
  });
});
