// The UAT report (next-release plan, step D): where user acceptance testing
// stands for one release, or the whole project. Client-facing, in the house
// layout. Pure — tested in uat-report.test.ts; lib/project-reports.ts
// gathers the data.

import { UAT_CASE_STATUSES, UAT_DEFECT_SEVERITIES, UAT_DEFECT_STATUSES } from "@/lib/constants";
import { h1, h2, houseTable, housePackage, labelled, metaTable, paragraph } from "@/lib/house-docx";
import { fmtReportDate } from "@/lib/sprint-report";

export type UatCaseRow = { code: string | null; title: string; priority: string; status: string; executedDate: string | null; release: string | null };
export type UatDefectRow = {
  code: string | null;
  title: string;
  severity: string;
  status: string;
  owner: string | null;
  targetFixDate: string | null;
  caseCode: string | null;
  release: string | null;
};
export type UatSignoff = { release: string; status: string; date: string | null; feedback: string | null };

export type UatReportData = {
  projectName: string;
  scope: string; // "Release 1.2 — Beta" or "All releases"
  preparedBy: string;
  reportDate: string;
  cases: UatCaseRow[];
  defects: UatDefectRow[];
  signoffs: UatSignoff[];
  /** The PM's note on blockers and risks, typed (or drafted with AI) when making the report. Older reports have none. */
  pmNote?: string | null;
};

const CLOSED_DEFECT = new Set(["Closed", "Rejected"]);
const BLOCKING_SEVERITY = new Set(["High", "Critical"]);

export const CASE_STATUS_LABEL: Record<string, string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  PASSED: "Passed",
  FAILED: "Failed",
  BLOCKED: "Blocked",
};

export type UatSummary = {
  total: number;
  byStatus: Record<string, number>;
  /** Run to a result: passed or failed. */
  executed: number;
  /** passed ÷ executed, one decimal; null before anything ran. */
  passRate: number | null;
  defectsOpen: number;
  defectsBySeverity: { severity: string; open: number; closed: number }[];
  defectsByStatus: Record<string, number>;
  /** Open High/Critical defects and Blocked cases: what stands between this and sign-off. */
  blockers: string[];
};

export function summarizeUat(d: Pick<UatReportData, "cases" | "defects">): UatSummary {
  const byStatus = Object.fromEntries(UAT_CASE_STATUSES.map((s) => [s, d.cases.filter((c) => c.status === s).length]));
  const executed = byStatus.PASSED + byStatus.FAILED;
  const open = d.defects.filter((x) => !CLOSED_DEFECT.has(x.status));
  const label = (code: string | null, title: string) => (code ? `${code} ${title}` : title);
  return {
    total: d.cases.length,
    byStatus,
    executed,
    passRate: executed ? Math.round((byStatus.PASSED / executed) * 1000) / 10 : null,
    defectsOpen: open.length,
    defectsBySeverity: [...UAT_DEFECT_SEVERITIES].reverse().map((severity) => ({
      severity,
      open: open.filter((x) => x.severity === severity).length,
      closed: d.defects.filter((x) => x.severity === severity && CLOSED_DEFECT.has(x.status)).length,
    })),
    defectsByStatus: Object.fromEntries(UAT_DEFECT_STATUSES.map((s) => [s, d.defects.filter((x) => x.status === s).length])),
    blockers: [
      ...open.filter((x) => BLOCKING_SEVERITY.has(x.severity)).map((x) => `${x.severity} defect: ${label(x.code, x.title)} (${x.status}${x.targetFixDate ? `, fix due ${fmtReportDate(x.targetFixDate)}` : ""})`),
      ...d.cases.filter((c) => c.status === "BLOCKED").map((c) => `Blocked case: ${label(c.code, c.title)}`),
    ],
  };
}

export function uatReportFileName(projectName: string, scope: string): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9.]+/g, "_").replace(/^_|_$/g, "");
  return `${clean(projectName)}_UAT_Report_${clean(scope)}.docx`;
}

export function buildUatReportDocx(d: UatReportData): Buffer {
  const s = summarizeUat(d);
  const signoffText = d.signoffs.length
    ? d.signoffs.map((x) => `${x.release}: ${x.status}${x.date ? ` (${fmtReportDate(x.date)})` : ""}`).join("; ")
    : "No release in scope";
  const body: string[] = [h1(d.projectName)];
  body.push(
    metaTable(
      [
        ["Project:", d.projectName, "Scope:", d.scope],
        ["Prepared By:", d.preparedBy, "Date:", fmtReportDate(d.reportDate)],
      ],
      [["UAT Sign-off:", signoffText]]
    )
  );

  body.push(h2("Summary"));
  body.push(
    paragraph(
      s.total === 0
        ? "No UAT cases have been written yet."
        : `${s.executed} of ${s.total} UAT case${s.total === 1 ? "" : "s"} have been run` +
            (s.passRate !== null ? `, with a ${s.passRate}% pass rate` : "") +
            `. ${s.defectsOpen} defect${s.defectsOpen === 1 ? " is" : "s are"} open` +
            (s.blockers.length ? `, and ${s.blockers.length} item${s.blockers.length === 1 ? " blocks" : "s block"} sign-off.` : ", and nothing blocks sign-off.")
    )
  );

  body.push(h2("Test Cases by Status"));
  body.push(
    houseTable(
      ["Status", "Cases"],
      [...UAT_CASE_STATUSES.map((st) => [CASE_STATUS_LABEL[st], String(s.byStatus[st])]), ["Total", String(s.total)], ["Pass rate (passed ÷ run)", s.passRate === null ? "—" : `${s.passRate}%`]],
      [5360, 4000]
    )
  );

  body.push(h2("Defects by Severity"));
  body.push(houseTable(["Severity", "Open", "Closed"], s.defectsBySeverity.map((x) => [x.severity, String(x.open), String(x.closed)]), [4360, 2500, 2500]));

  body.push(h2("Open Blockers"));
  body.push(s.blockers.length ? houseTable(["#", "Blocker"], s.blockers.map((b, i) => [String(i + 1), b]), [900, 8460]) : paragraph("Nothing blocks sign-off."));
  for (const p of (d.pmNote ?? "").split(/\n\s*\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)) body.push(paragraph(p));

  const openDefects = d.defects.filter((x) => !CLOSED_DEFECT.has(x.status));
  if (openDefects.length) {
    body.push(h2("Open Defects"));
    body.push(
      houseTable(
        ["ID", "Defect", "Severity", "Status", "Fix due"],
        openDefects.map((x) => [x.code ?? "—", x.title, x.severity, x.status, x.targetFixDate ? fmtReportDate(x.targetFixDate) : "—"]),
        [1100, 4060, 1300, 1500, 1400]
      )
    );
  }

  if (d.cases.length) {
    body.push(h2("Test Cases"));
    body.push(
      houseTable(
        ["ID", "Case", "Priority", "Status", "Run on"],
        d.cases.map((c) => [c.code ?? "—", c.title, c.priority, CASE_STATUS_LABEL[c.status] ?? c.status, c.executedDate ? fmtReportDate(c.executedDate) : "—"]),
        [1100, 4260, 1200, 1400, 1400]
      )
    );
  }

  body.push(h2("Sign-off"));
  if (d.signoffs.length === 0) body.push(paragraph("No release is in scope."));
  for (const x of d.signoffs) {
    body.push(labelled(`${x.release}:`, `${x.status}${x.date ? ` on ${fmtReportDate(x.date)}` : ""}`));
    if (x.feedback?.trim()) body.push(paragraph(x.feedback.trim()));
  }
  return housePackage(body.join(""));
}
