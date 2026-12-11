// The sprint report (next-release plan, step D): the client-facing review of
// one sprint plus the plan for the next, in the BS23 house layout. Pure —
// tested in sprint-report.test.ts; lib/project-reports.ts gathers the data.
//
// A sprint that hasn't started gets a plan-only report ("Sprint 1 Plan").
// Otherwise: header, review summary, completed tasks, carry-over, velocity,
// client feedback, and the next sprint's plan. No money anywhere.

import { h1, h2, houseTable, housePackage, labelled, metaTable, paragraph } from "@/lib/house-docx";

export type ReportTask = { wbsNumber: string; title: string; milestone: string | null; storyPoints: number };

export type SprintReportData = {
  projectName: string;
  sprintName: string;
  periodStart: string; // ISO
  periodEnd: string;
  preparedBy: string;
  reportDate: string;
  goal: string | null;
  /** Not started: the report is the sprint's plan only. */
  planOnly: boolean;
  closed: boolean;
  completed: ReportTask[];
  carryOver: (ReportTask & { movedTo: string | null; pctComplete: number })[];
  velocity: {
    plannedTasks: number;
    completedTasks: number;
    carriedTasks: number;
    /** completed ÷ (completed + carried), one decimal; null with nothing planned. */
    completionRate: number | null;
    plannedPoints: number;
    earnedPoints: number;
  };
  /** Written by the portal from the numbers; `pmNote` (typed when making the report) follows it. */
  summary: string;
  pmNote: string | null;
  feedback: string | null;
  meetingLink: string | null;
  /** The sprint after this one, for "Upcoming Sprint Plan"; for a plan-only report, this sprint itself. */
  plan: { name: string; goal: string | null; periodStart: string; periodEnd: string; tasks: ReportTask[] } | null;
};

/** A task's contribution to the sprint, as lib/calculations.ts records it. */
export type SprintEntry = { taskId: string; wbsNumber: string; title: string; storyPoints: number; pctComplete: number };

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Splits a sprint's tasks into done (100%) and carried over, with where each carried task went. */
export function splitSprintTasks(
  entries: SprintEntry[],
  context: { milestoneOf: (taskId: string) => string | null; movedTo: (taskId: string) => string | null }
): Pick<SprintReportData, "completed" | "carryOver" | "velocity"> {
  const byWbs = [...entries].sort((a, b) => a.wbsNumber.localeCompare(b.wbsNumber, undefined, { numeric: true }));
  const task = (e: SprintEntry): ReportTask => ({ wbsNumber: e.wbsNumber, title: e.title, milestone: context.milestoneOf(e.taskId), storyPoints: e.storyPoints });
  const completed = byWbs.filter((e) => e.pctComplete >= 1).map(task);
  const carryOver = byWbs.filter((e) => e.pctComplete < 1).map((e) => ({ ...task(e), movedTo: context.movedTo(e.taskId), pctComplete: e.pctComplete }));
  const done = completed.length;
  const carried = carryOver.length;
  return {
    completed,
    carryOver,
    velocity: {
      plannedTasks: entries.length,
      completedTasks: done,
      carriedTasks: carried,
      completionRate: done + carried ? round1((done / (done + carried)) * 100) : null,
      plannedPoints: round2(entries.reduce((s, e) => s + e.storyPoints, 0)),
      earnedPoints: round2(entries.filter((e) => e.pctComplete >= 1).reduce((s, e) => s + e.storyPoints, 0)),
    },
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The review summary the portal writes: what the sprint set out to do, the outcome, any slippage, what's next. Factual, no adjectives. */
export function sprintSummary(d: Pick<SprintReportData, "sprintName" | "goal" | "velocity" | "carryOver" | "closed" | "plan">): string {
  const v = d.velocity;
  if (v.plannedTasks === 0) return `${d.sprintName} had no work items committed.`;
  const parts: string[] = [];
  parts.push(d.goal ? `${d.sprintName} set out to ${d.goal.replace(/^to\s+/i, "").replace(/\.$/, "")}.` : `${d.sprintName} covered ${plural(v.plannedTasks, "work item")}.`);
  parts.push(
    `The team ${d.closed ? "completed" : "has completed"} ${v.completedTasks} of ${plural(v.plannedTasks, "work item")}` +
      (v.completionRate !== null ? ` (${v.completionRate}% completion)` : "") +
      `, ${v.earnedPoints} of ${v.plannedPoints} story points.`
  );
  if (v.carriedTasks > 0) {
    const moved = Array.from(new Set(d.carryOver.map((t) => t.movedTo).filter((m): m is string => !!m)));
    parts.push(`${plural(v.carriedTasks, "item")} ${v.carriedTasks === 1 ? "carries" : "carry"} over${moved.length ? ` to ${moved.join(", ")}` : ""}.`);
  } else if (d.closed) {
    parts.push("Every committed item was completed.");
  }
  if (d.plan) parts.push(d.plan.goal ? `${d.plan.name} will focus on ${d.plan.goal.replace(/^to\s+/i, "").replace(/\.$/, "")}.` : `${d.plan.name} is planned next.`);
  return parts.join(" ");
}

export function fmtReportDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

const period = (start: string, end: string) => `${fmtReportDate(start)} – ${fmtReportDate(end)}`;

/** Drops the Milestone column when no task has one (the house layout's "Epic" column). */
function taskTable(headers: [string, string, string, string], rows: (ReportTask & { last: string })[]): string {
  const withMilestone = rows.some((r) => r.milestone);
  return withMilestone
    ? houseTable(headers, rows.map((r) => [r.wbsNumber, r.title, r.milestone ?? "—", r.last]), [1300, 4160, 2300, 1600])
    : houseTable([headers[0], headers[1], headers[3]], rows.map((r) => [r.wbsNumber, r.title, r.last]), [1300, 6060, 2000]);
}

export function sprintReportFileName(projectName: string, sprintName: string): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `${clean(projectName)}_${clean(sprintName)}_Report.docx`;
}

export function buildSprintReportDocx(d: SprintReportData): Buffer {
  const body: string[] = [h1(d.projectName)];
  body.push(
    metaTable(
      [
        ["Project:", d.projectName, "Sprint:", d.sprintName],
        ["Reporting Period:", period(d.periodStart, d.periodEnd), "Prepared By:", d.preparedBy],
        ["Document Version:", "v1.0", "Date:", fmtReportDate(d.reportDate)],
      ],
      [["Sprint Goal:", d.goal ?? "—"]]
    )
  );

  if (!d.planOnly) {
    body.push(h2("Sprint Review Summary"), paragraph(d.summary));
    if (d.pmNote) body.push(paragraph(d.pmNote));

    body.push(h2("Completed Sprint Tasks"));
    body.push(
      d.completed.length
        ? taskTable(["WBS / ID", "Feature / Summary", "Milestone", "Status"], d.completed.map((t) => ({ ...t, last: "✅ Done" })))
        : paragraph("No work items were completed in this sprint.")
    );

    if (d.carryOver.length) {
      body.push(h2("Carry-Over Tasks"));
      body.push(
        taskTable(
          ["WBS / ID", "Task / Module", "Milestone", "Rescheduled To"],
          d.carryOver.map((t) => ({ ...t, last: `${t.movedTo ?? "—"} (${Math.round(t.pctComplete * 100)}% done)` }))
        )
      );
    }

    const v = d.velocity;
    body.push(h2("Velocity"));
    body.push(
      houseTable(
        ["Metric", "Value"],
        [
          ["Total Tasks Planned", String(v.plannedTasks)],
          ["Tasks Completed", String(v.completedTasks)],
          ["Tasks Carried Forward", String(v.carriedTasks)],
          ["Completion Rate", v.completionRate === null ? "—" : `${v.completionRate}%`],
          ["Story Points Planned / Completed", `${v.plannedPoints} / ${v.earnedPoints}`],
        ],
        [5360, 4000]
      )
    );

    body.push(h2("Client Feedback"));
    if (d.meetingLink) body.push(labelled("Sprint Review meeting:", d.meetingLink));
    body.push(paragraph(d.feedback?.trim() ? d.feedback.trim() : "No comments for this sprint."));
  }

  if (d.plan) {
    body.push(h2(d.planOnly ? `${d.plan.name} Plan` : "Upcoming Sprint Plan"));
    body.push(labelled(d.planOnly ? "Sprint Goal:" : "Upcoming Sprint Goal:", d.plan.goal ?? "—"));
    if (!d.planOnly) body.push(labelled("Dates:", period(d.plan.periodStart, d.plan.periodEnd)));
    body.push(
      d.plan.tasks.length
        ? taskTable(["WBS / ID", "Task / Feature", "Milestone", "Story Points"], d.plan.tasks.map((t) => ({ ...t, last: String(t.storyPoints) })))
        : paragraph("No work items are committed to it yet.")
    );
  }
  return housePackage(body.join(""));
}
