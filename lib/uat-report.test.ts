import { describe, it, expect } from "vitest";
import PizZip from "pizzip";
import { buildUatReportDocx, summarizeUat, uatReportFileName, type UatCaseRow, type UatDefectRow, type UatReportData } from "./uat-report";

const c = (status: string, code: string): UatCaseRow => ({ code, title: `Case ${code}`, priority: "Medium", status, executedDate: null, release: "1.0" });
const d = (severity: string, status: string, code: string): UatDefectRow => ({ code, title: `Defect ${code}`, severity, status, owner: null, targetFixDate: "2026-12-20T00:00:00.000Z", caseCode: null, release: "1.0" });

const data: UatReportData = {
  projectName: "Acme Portal",
  scope: "Release 1.0 — Beta",
  preparedBy: "Pat PM",
  reportDate: "2026-12-11T00:00:00.000Z",
  cases: [c("PASSED", "U1"), c("PASSED", "U2"), c("PASSED", "U3"), c("FAILED", "U4"), c("BLOCKED", "U5"), c("NOT_STARTED", "U6")],
  defects: [d("Critical", "Open", "D1"), d("High", "Closed", "D2"), d("Low", "Fixed", "D3"), d("Medium", "Rejected", "D4")],
  signoffs: [{ release: "1.0 — Beta", status: "Pending", date: null, feedback: null }],
};

describe("summarizeUat", () => {
  it("counts cases by status and the pass rate over cases run", () => {
    const s = summarizeUat(data);
    expect(s.total).toBe(6);
    expect(s.executed).toBe(4);
    expect(s.passRate).toBe(75);
    expect(s.byStatus).toMatchObject({ PASSED: 3, FAILED: 1, BLOCKED: 1, NOT_STARTED: 1, IN_PROGRESS: 0 });
  });
  it("treats Closed and Rejected defects as closed, and lists severities worst first", () => {
    const s = summarizeUat(data);
    expect(s.defectsOpen).toBe(2);
    expect(s.defectsBySeverity).toEqual([
      { severity: "Critical", open: 1, closed: 0 },
      { severity: "High", open: 0, closed: 1 },
      { severity: "Medium", open: 0, closed: 1 },
      { severity: "Low", open: 1, closed: 0 },
    ]);
  });
  it("names open High/Critical defects and blocked cases as blockers", () => {
    const b = summarizeUat(data).blockers;
    expect(b).toHaveLength(2);
    expect(b[0]).toContain("Critical defect: D1 Defect D1 (Open, fix due 20 Dec 2026)");
    expect(b[1]).toBe("Blocked case: U5 Case U5");
  });
  it("has no pass rate before anything ran", () => {
    expect(summarizeUat({ cases: [c("NOT_STARTED", "U1")], defects: [] }).passRate).toBeNull();
  });
});

describe("buildUatReportDocx", () => {
  it("writes the sections and the summary line", () => {
    const doc = new PizZip(buildUatReportDocx(data)).file("word/document.xml")!.asText();
    for (const h of ["Summary", "Test Cases by Status", "Defects by Severity", "Open Blockers", "Open Defects", "Sign-off"]) expect(doc).toContain(h);
    expect(doc).toContain("4 of 6 UAT cases have been run, with a 75% pass rate. 2 defects are open, and 2 items block sign-off.");
    expect(doc).toContain("Release 1.0 — Beta");
  });
  it("puts the PM's note under the open blockers, one paragraph each, and older reports without one still build", () => {
    const doc = new PizZip(buildUatReportDocx({ ...data, pmNote: "Sign-off waits on D1.\n\nWe retest U4 next." })).file("word/document.xml")!.asText();
    const blockers = doc.indexOf("Open Blockers");
    expect(doc.indexOf("Sign-off waits on D1.")).toBeGreaterThan(blockers);
    expect(doc.indexOf("We retest U4 next.")).toBeLessThan(doc.indexOf("Open Defects"));
    // `data` has no pmNote at all, like a report stored before the note existed.
    expect("pmNote" in data).toBe(false);
    expect(() => buildUatReportDocx(data)).not.toThrow();
  });
  it("builds a safe file name", () => {
    expect(uatReportFileName("Acme Portal", "Release 1.0 — Beta")).toBe("Acme_Portal_UAT_Report_Release_1.0_Beta.docx");
  });
});
