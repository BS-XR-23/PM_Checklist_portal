// The CPI report (next-release plan, step D): the BS23 house CPI workbook,
// one block per sprint instead of per week, newest on the left. Internal only.
// Pure — tested in cpi-report.test.ts; lib/project-reports.ts gathers the data.
//
// The figures are the portal's own, so the report agrees with the Sprints
// page: PV = committed story points; EV = points of tasks at 100% (0/100
// rule); AC = hours logged on the sprint's tasks ÷ 8 × competency multiplier;
// CPI = EV ÷ AC (the Sprints page's "Effort Index"); SPI = EV ÷ PV.
// Competency multipliers are Super Admin-only in the portal, so the
// per-person multiplier and weighted-hours columns appear only in a Super
// Admin's download (showMultipliers).

import { buildStyledWorkbook, colName, type Cell, type Sheet } from "@/lib/xlsx-writer";
import { fmtReportDate } from "@/lib/sprint-report";

export type CpiPerson = { name: string; multiplier: number | null; engagement: number; hours: number | null };
export type CpiTask = { wbsNumber: string; title: string; storyPoints: number; pctComplete: number; hours: number };
export type CpiSprint = {
  name: string;
  start: string;
  end: string;
  status: "Open" | "Closed";
  workingDays: number;
  people: CpiPerson[];
  tasks: CpiTask[];
  pv: number;
  ev: number;
  ac: number;
};
export type CpiWbsRow = { wbsNumber: string; title: string; storyPoints: number; milestone: string | null; sprint: string | null; pctComplete: number };

export type CpiReportData = {
  projectName: string;
  preparedBy: string;
  reportDate: string;
  /** Started sprints, newest first. */
  sprints: CpiSprint[];
  wbs: CpiWbsRow[];
  competencies: { level: string; multiplier: number }[];
};

export type CpiMetrics = { cv: number; sv: number; cpi: number | null; spi: number | null; cumEv: number; cumAc: number; cumCpi: number | null };

const ratio = (a: number, b: number) => (b ? a / b : null);

/** Per sprint (same order as given, newest first): variances, indices, and cumulative EV/AC/CPI through that sprint. */
export function cpiMetrics(sprints: Pick<CpiSprint, "pv" | "ev" | "ac">[]): CpiMetrics[] {
  return sprints.map((s, i) => {
    const older = sprints.slice(i);
    const cumEv = older.reduce((n, x) => n + x.ev, 0);
    const cumAc = older.reduce((n, x) => n + x.ac, 0);
    return { cv: s.ev - s.ac, sv: s.ev - s.pv, cpi: ratio(s.ev, s.ac), spi: ratio(s.ev, s.pv), cumEv, cumAc, cumCpi: ratio(cumEv, cumAc) };
  });
}

/** Working days in a sprint, both dates included. The Bangladesh weekend (Friday, Saturday) is skipped, as in lib/my-work. Dates are read in UTC. */
export function workingDaysBetween(startIso: string, endIso: string, weekend: number[] = [5, 6]): number {
  const s = new Date(startIso);
  const e = new Date(endIso);
  const end = Date.UTC(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate());
  let n = 0;
  for (let t = Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()); t <= end; t += 86_400_000) {
    if (!weekend.includes(new Date(t).getUTCDay())) n++;
  }
  return n;
}

export function cpiReportFileName(projectName: string): string {
  return `${projectName.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}_CPI_Report.xlsx`;
}

const r2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

export function buildCpiReportXlsx(d: CpiReportData, opts: { showMultipliers: boolean }): Buffer {
  const BLOCK = 7; // 6 data columns + a separator
  const people = Array.from(new Set(d.sprints.flatMap((s) => s.people.map((p) => p.name)))).sort((a, b) => a.localeCompare(b));
  const maxTasks = Math.max(1, ...d.sprints.map((s) => s.tasks.length));
  const metrics = cpiMetrics(d.sprints);

  const ROW_BAR = 2; // 0-based row indexes
  const ROW_DATES = 3;
  const ROW_HEAD = 4;
  const ROW_PEOPLE = 5;
  const ROW_TOTAL = ROW_PEOPLE + people.length;
  const ROW_WBS_HEAD = ROW_TOTAL + 2;
  const ROW_TASKS = ROW_WBS_HEAD + 1;
  const ROW_METRICS = ROW_TASKS + maxTasks + 1;
  const METRIC_LABELS = ["PV (planned, SP)", "EV (earned, SP)", "AC (actual, man-days)", "CV (EV − AC)", "SV (EV − PV)", "CPI (EV ÷ AC)", "SPI (EV ÷ PV)", "Cumulative EV", "Cumulative AC", "Cumulative CPI"];
  const totalRows = ROW_METRICS + METRIC_LABELS.length + 2;

  const rows: Cell[][] = Array.from({ length: totalRows }, () => []);
  const set = (r: number, c: number, cell: Cell) => {
    rows[r][c] = cell;
  };
  // The note under the title runs across the first block instead of wrapping in column A.
  const merges: string[] = [`A2:${colName(BLOCK)}2`];

  set(0, 0, { v: `${d.projectName} — Sprint CPI Report`, s: "title" });
  set(1, 0, { v: `Made ${fmtReportDate(d.reportDate)} by ${d.preparedBy}. 1 story point = 8 hours = 1 man-day. Newest sprint on the left.`, s: "note" });
  set(ROW_HEAD, 0, { v: "Team", s: "sub" });
  people.forEach((name, i) => set(ROW_PEOPLE + i, 0, { v: name, s: "text" }));
  set(ROW_TOTAL, 0, { v: "Sprint totals", s: "metricLabel" });
  set(ROW_WBS_HEAD, 0, { v: "WBS worked on", s: "sub" });
  METRIC_LABELS.forEach((l, i) => set(ROW_METRICS + i, 0, { v: l, s: "metricLabel" }));

  const personHeads = opts.showMultipliers
    ? ["Engagement", "Planned Hrs", "Jira Hrs", "Productive", "Multiplier", "Weighted Hrs"]
    : ["Engagement", "Planned Hrs", "Jira Hrs", "Productive", "", ""];

  d.sprints.forEach((s, b) => {
    const c0 = 1 + b * BLOCK;
    const cap = s.workingDays * 8;
    set(ROW_BAR, c0, { v: `${s.name} (${s.status})`, s: "bar" });
    for (let k = 1; k < 6; k++) set(ROW_BAR, c0 + k, { v: null, s: "bar" });
    merges.push(`${colName(c0)}${ROW_BAR + 1}:${colName(c0 + 5)}${ROW_BAR + 1}`);
    set(ROW_DATES, c0, { v: fmtReportDate(s.start), s: "text" });
    set(ROW_DATES, c0 + 1, { v: fmtReportDate(s.end), s: "text" });
    set(ROW_DATES, c0 + 2, { v: `${s.workingDays} working days`, s: "text" });
    personHeads.forEach((h, k) => h && set(ROW_HEAD, c0 + k, { v: h, s: "sub" }));

    let planned = 0;
    let logged = 0;
    let weighted = 0;
    people.forEach((name, i) => {
      const p = s.people.find((x) => x.name === name);
      if (!p) return;
      const plannedHrs = p.engagement * cap;
      planned += plannedHrs;
      logged += p.hours ?? 0;
      set(ROW_PEOPLE + i, c0, { v: p.engagement, s: "pct" });
      set(ROW_PEOPLE + i, c0 + 1, { v: r2(plannedHrs), s: "num" });
      set(ROW_PEOPLE + i, c0 + 2, { v: p.hours, s: "num" });
      set(ROW_PEOPLE + i, c0 + 3, { v: p.hours !== null && cap ? p.hours / cap : null, s: "pct" });
      if (opts.showMultipliers) {
        const w = p.hours !== null && p.multiplier !== null ? p.hours * p.multiplier : null;
        weighted += w ?? 0;
        set(ROW_PEOPLE + i, c0 + 4, { v: p.multiplier, s: "num" });
        set(ROW_PEOPLE + i, c0 + 5, { v: r2(w), s: "num" });
      }
    });
    set(ROW_TOTAL, c0 + 1, { v: r2(planned), s: "metric" });
    set(ROW_TOTAL, c0 + 2, { v: r2(logged), s: "metric" });
    if (opts.showMultipliers) set(ROW_TOTAL, c0 + 5, { v: r2(weighted), s: "metric" });

    ["WBS #", "Task", "Story Points", "% Complete", "Earned (SP)", "Task Hrs"].forEach((h, k) => set(ROW_WBS_HEAD, c0 + k, { v: h, s: "sub" }));
    s.tasks.forEach((t, i) => {
      const r = ROW_TASKS + i;
      set(r, c0, { v: t.wbsNumber, s: "text" });
      set(r, c0 + 1, { v: t.title, s: "text" });
      set(r, c0 + 2, { v: t.storyPoints, s: "num" });
      set(r, c0 + 3, { v: t.pctComplete, s: "pct" });
      set(r, c0 + 4, { v: t.pctComplete >= 1 ? t.storyPoints : 0, s: "num" });
      set(r, c0 + 5, { v: r2(t.hours), s: "num" });
    });

    const m = metrics[b];
    [s.pv, s.ev, s.ac, m.cv, m.sv, m.cpi, m.spi, m.cumEv, m.cumAc, m.cumCpi].forEach((v, i) => set(ROW_METRICS + i, c0, { v: r2(v), s: "metric" }));
  });

  const sprintSheet: Sheet = {
    name: "Sprint CPI",
    rows,
    merges,
    colWidths: [24, ...d.sprints.flatMap(() => [11, 30, 12, 11, 11, 11, 3])],
    freeze: `B${ROW_HEAD + 2}`,
  };

  const deliveryPct = (() => {
    const pts = d.wbs.reduce((n, w) => n + w.storyPoints, 0);
    return pts ? d.wbs.reduce((n, w) => n + w.storyPoints * w.pctComplete, 0) / pts : null;
  })();
  const wbsRows: Cell[][] = [
    ["SL", "Summary", "Story Points", "Milestone", "Sprint", "Progress %", "Earned (SP)"].map((h) => ({ v: h, s: "sub" as const })),
    ...d.wbs.map((w) => [
      { v: w.wbsNumber, s: "text" as const },
      { v: w.title, s: "text" as const },
      { v: w.storyPoints, s: "num" as const },
      { v: w.milestone ?? "", s: "text" as const },
      { v: w.sprint ?? "Backlog", s: "text" as const },
      { v: w.pctComplete, s: "pct" as const },
      { v: r2(w.storyPoints * w.pctComplete), s: "num" as const },
    ]),
    [],
    [{ v: "Total planned value / BAC (SP)", s: "metricLabel" }, null, { v: r2(d.wbs.reduce((n, w) => n + w.storyPoints, 0)), s: "metric" }],
    [{ v: "Total earned value (SP)", s: "metricLabel" }, null, { v: r2(d.wbs.reduce((n, w) => n + w.storyPoints * w.pctComplete, 0)), s: "metric" }],
    [{ v: "Overall project progress", s: "metricLabel" }, null, { v: deliveryPct, s: "pct" }],
  ];

  const guide: Cell[][] = [
    [{ v: `${d.projectName} — Sprint CPI Report`, s: "title" }],
    [{ v: `Made ${fmtReportDate(d.reportDate)} by ${d.preparedBy} from the PM Portal. Internal: don't send to the client.`, s: "note" }],
    [],
    [{ v: "How to read it", s: "bold" }],
    ["Sprint CPI: one block per sprint, newest on the left. Each block has the team's engagement and logged (Jira) hours, the WBS items worked on, and the sprint's figures."],
    ["PV: story points committed to the sprint. EV: points of the items that reached 100% (the portal's 0/100 rule)."],
    ["AC: hours logged on the sprint's tasks ÷ 8 × each task's competency multiplier, in man-days. CPI = EV ÷ AC (\"Effort Index\" on the Sprints page); above 1 means more scope delivered than effort spent."],
    ["SPI = EV ÷ PV; below 1 means behind plan. Cumulative EV, AC and CPI add up every sprint up to and including that one."],
    ["Planned Hrs = engagement × working days (Sunday–Thursday) × 8. Productive = Jira hours ÷ the sprint's full-time hours."],
    [opts.showMultipliers ? "Multiplier and Weighted Hrs (Jira hours × multiplier) are shown because a Super Admin downloaded this copy." : "Competency multipliers are visible to Super Admin only, so this copy leaves them out."],
    ["WBS: every task with its progress; Earned there is points × % complete, so the overall progress matches Delivery % in the portal."],
    ["Read flags: CPI below 0.9 (effort running ahead of scope delivered), SPI below 0.85 (behind plan), one person carrying most of the hours."],
  ];

  const sheets: Sheet[] = [
    { name: "Guide", rows: guide, colWidths: [140] },
    sprintSheet,
    { name: "WBS", rows: wbsRows, colWidths: [10, 50, 12, 20, 16, 11, 12], freeze: "A2" },
  ];
  if (opts.showMultipliers) {
    sheets.push({
      name: "Config",
      rows: [
        [{ v: "Competency level", s: "sub" }, { v: "Multiplier", s: "sub" }],
        ...d.competencies.map((c) => [{ v: c.level, s: "text" as const }, { v: c.multiplier, s: "num" as const }]),
        [],
        [{ v: "1 story point = 8 hours = 1 man-day.", s: "note" }],
      ],
      colWidths: [24, 12],
    });
  }
  return buildStyledWorkbook(sheets);
}
