import { describe, it, expect } from "vitest";
import PizZip from "pizzip";
import { buildSprintReportDocx, fmtReportDate, splitSprintTasks, sprintReportFileName, sprintSummary, type SprintEntry, type SprintReportData } from "./sprint-report";

const entries: SprintEntry[] = [
  { taskId: "t10", wbsNumber: "10", title: "Reports", storyPoints: 3, pctComplete: 0.5 },
  { taskId: "t2", wbsNumber: "2", title: "Login", storyPoints: 5, pctComplete: 1 },
  { taskId: "t3", wbsNumber: "3", title: "Profile", storyPoints: 2, pctComplete: 1 },
  { taskId: "t4", wbsNumber: "4", title: "Search", storyPoints: 4, pctComplete: 0.9 },
];
const context = { milestoneOf: (id: string) => (id === "t2" ? "M1" : null), movedTo: (id: string) => (id === "t10" ? "Sprint 5" : id === "t4" ? "Backlog" : null) };

function report(over: Partial<SprintReportData> = {}): SprintReportData {
  const split = splitSprintTasks(entries, context);
  const base = {
    projectName: "Acme Portal",
    sprintName: "Sprint 4",
    periodStart: "2026-11-01T00:00:00.000Z",
    periodEnd: "2026-11-14T00:00:00.000Z",
    preparedBy: "Pat PM",
    reportDate: "2026-11-15T00:00:00.000Z",
    goal: "finish sign-in & profile",
    planOnly: false,
    closed: true,
    ...split,
    summary: "",
    pmNote: null,
    feedback: null,
    meetingLink: null,
    plan: { name: "Sprint 5", goal: "Search", periodStart: "2026-11-15T00:00:00.000Z", periodEnd: "2026-11-28T00:00:00.000Z", tasks: [{ wbsNumber: "10", title: "Reports", milestone: null, storyPoints: 3 }] },
    ...over,
  };
  return { ...base, summary: base.planOnly ? "" : sprintSummary(base) };
}

const xml = (d: SprintReportData) => new PizZip(buildSprintReportDocx(d)).file("word/document.xml")!.asText();

describe("splitSprintTasks", () => {
  it("splits done from carried over, in WBS order, with where each carried task went", () => {
    const s = splitSprintTasks(entries, context);
    expect(s.completed.map((t) => t.wbsNumber)).toEqual(["2", "3"]);
    expect(s.completed[0].milestone).toBe("M1");
    expect(s.carryOver.map((t) => [t.wbsNumber, t.movedTo])).toEqual([
      ["4", "Backlog"],
      ["10", "Sprint 5"],
    ]);
  });
  it("counts velocity on the 0/100 rule", () => {
    expect(splitSprintTasks(entries, context).velocity).toEqual({ plannedTasks: 4, completedTasks: 2, carriedTasks: 2, completionRate: 50, plannedPoints: 14, earnedPoints: 7 });
  });
  it("keeps quarter story points as they are", () => {
    const quarters = [0.25, 0.5, 0.75, 0.25, 7].map((storyPoints, i) => ({ taskId: `q${i}`, wbsNumber: String(i), title: "x", storyPoints, pctComplete: i === 0 ? 1 : 0 }));
    expect(splitSprintTasks(quarters, context).velocity).toMatchObject({ plannedPoints: 8.75, earnedPoints: 0.25 });
  });
  it("has no completion rate with nothing planned", () => {
    expect(splitSprintTasks([], context).velocity.completionRate).toBeNull();
  });
});

describe("sprintSummary", () => {
  it("states the goal, the outcome, the carry-over and what's next", () => {
    const s = report().summary;
    expect(s).toContain("Sprint 4 set out to finish sign-in & profile.");
    expect(s).toContain("completed 2 of 4 work items (50% completion), 7 of 14 story points.");
    expect(s).toContain("2 items carry over to Backlog, Sprint 5.");
    expect(s).toContain("Sprint 5 will focus on Search.");
  });
  it("speaks in the present for a sprint still running", () => {
    expect(report({ closed: false }).summary).toContain("has completed");
  });
  it("handles a sprint with nothing committed", () => {
    expect(sprintSummary({ ...report(), velocity: splitSprintTasks([], context).velocity })).toBe("Sprint 4 had no work items committed.");
  });
});

describe("buildSprintReportDocx", () => {
  it("writes a Word package with the house sections, escaped", () => {
    const zip = new PizZip(buildSprintReportDocx(report({ feedback: "Looks <good>", meetingLink: "https://meet.example/x" })));
    for (const f of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml"]) expect(zip.file(f)).not.toBeNull();
    const doc = zip.file("word/document.xml")!.asText();
    for (const h of ["Sprint Review Summary", "Completed Sprint Tasks", "Carry-Over Tasks", "Velocity", "Client Feedback", "Upcoming Sprint Plan"]) expect(doc).toContain(h);
    expect(doc).toContain("finish sign-in &amp; profile");
    expect(doc).toContain("Looks &lt;good&gt;");
    expect(doc).toContain("https://meet.example/x");
  });
  it("says so when the client gave no feedback", () => {
    expect(xml(report())).toContain("No comments for this sprint.");
  });
  it("makes a plan-only report for a sprint that hasn't started", () => {
    const doc = xml(report({ planOnly: true, plan: { name: "Sprint 4", goal: null, periodStart: "2026-11-01T00:00:00.000Z", periodEnd: "2026-11-14T00:00:00.000Z", tasks: [] } }));
    expect(doc).toContain("Sprint 4 Plan");
    expect(doc).not.toContain("Sprint Review Summary");
    expect(doc).not.toContain("Velocity");
  });
  it("carries no money", () => {
    expect(xml(report())).not.toMatch(/BDT|USD|\$|৳|Budget|Cost/);
  });
});

describe("helpers", () => {
  it("formats dates in UTC and builds a safe file name", () => {
    expect(fmtReportDate("2026-11-01T00:00:00.000Z")).toBe("1 Nov 2026");
    expect(sprintReportFileName("Acme / Portal", "Sprint 4")).toBe("Acme_Portal_Sprint_4_Report.docx");
  });
});
