import { describe, it, expect } from "vitest";
import PizZip from "pizzip";
import { buildStatusReportDocx, defaultPeriod, inPeriod, reportFileName, statusReportBody, type StatusReportData } from "./status-report";

const data: StatusReportData = {
  version: 1,
  generatedAt: "2026-12-10T11:00:00.000Z",
  period: { start: "2026-12-04T00:00:00.000Z", end: "2026-12-10T00:00:00.000Z" },
  project: { name: "Acme <Portal> & Co", client: "Acme", pms: ["Rina"], startDate: null, endDate: "2027-03-01T00:00:00.000Z", plannedEnd: null },
  rag: "AMBER",
  healthReasons: ["SPI 0.95"],
  progress: { overallPct: 0.42, deliveryPct: 0.3, stage: "Development", donePoints: 30, totalPoints: 100, spi: 0.95, effortIndex: null, sprint: null },
  completed: { checklist: [{ text: "Prepare the PMP", checklist: "PM", date: "2026-12-05T00:00:00.000Z" }], milestones: [], sprints: [{ name: "Sprint 3", earned: 18, planned: 20 }] },
  comingUp: { milestones: [{ name: "Beta", due: "2026-12-20T00:00:00.000Z" }], checklist: [] },
  risks: [{ type: "Risk", description: "Vendor API late", rating: "High / High", owner: "Rina", mitigation: null, escalated: true }],
  dependencies: [],
  actions: [{ description: "Chase API keys", owner: null, due: "2026-12-01T00:00:00.000Z", overdue: true }],
  changeRequests: [],
  commentary: "Good week.\n\nBeta on track.",
};

describe("periods", () => {
  it("defaults to the 7 days ending today", () => {
    const { start, end } = defaultPeriod(new Date(2026, 11, 10, 17, 30));
    expect(start).toEqual(new Date(2026, 11, 4));
    expect(end).toEqual(new Date(2026, 11, 10));
  });
  it("compares whole days, inclusive", () => {
    const s = new Date(2026, 11, 4);
    const e = new Date(2026, 11, 10);
    expect(inPeriod(new Date(2026, 11, 10, 23, 59), s, e)).toBe(true);
    expect(inPeriod(new Date(2026, 11, 4, 0, 0), s, e)).toBe(true);
    expect(inPeriod(new Date(2026, 11, 11), s, e)).toBe(false);
    expect(inPeriod(null, s, e)).toBe(false);
  });
});

describe("statusReportBody", () => {
  const xml = statusReportBody(data);
  it("escapes text", () => {
    expect(xml).toContain("Acme &lt;Portal&gt; &amp; Co");
    expect(xml).not.toContain("<Portal>");
  });
  it("covers every section, with empty-state text", () => {
    for (const s of ["PM commentary", "Progress", "Completed this period", "Coming up", "Key risks and issues", "Overdue dependencies", "Open action items", "Change requests"]) expect(xml).toContain(s);
    expect(xml).toContain("No overdue dependencies.");
    expect(xml).toContain("At Risk");
    expect(xml).toContain("Risk (escalated)");
    expect(xml).toContain("(overdue)");
    expect(xml).toContain("Sprint closed: Sprint 3");
  });
});

describe("buildStatusReportDocx", () => {
  it("is a valid docx package", () => {
    const zip = new PizZip(buildStatusReportDocx(data));
    for (const f of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "word/_rels/document.xml.rels"]) expect(zip.file(f)).not.toBeNull();
    expect(zip.file("word/document.xml")!.asText()).toContain("Project Status Report");
  });
  it("names the file after the project and period end", () => {
    expect(reportFileName("Acme <Portal> & Co", data.period.end)).toBe("Acme-Portal-Co-Status-Report-2026-12-10.docx");
  });
});
