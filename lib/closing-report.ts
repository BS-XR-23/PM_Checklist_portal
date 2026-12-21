// Project closing report (Phase 3): the snapshot it's built from and the .docx
// it becomes. Pure (no DB) — tested in closing-report.test.ts; the data is
// gathered by lib/closing-report-service.ts.
//
// Laid out on the usual closure-report sections until the PMO's template
// arrives; only closingReportBody() changes when it does. Unlike the weekly
// status report this one is for BS23 (PMO and management), so it includes
// contract value and collections.

import { bullet, docxPackage, para, section, table } from "@/lib/docx-writer";
import { fmtDate, ragText } from "@/lib/status-report";
import type { Rag } from "@/lib/rag";

export type ClosingReportData = {
  version: 1;
  generatedAt: string;
  project: {
    name: string;
    client: string | null;
    pms: string[];
    projectType: string | null;
    practiceArea: string | null;
    technology: string | null;
  };
  schedule: { plannedStart: string | null; plannedEnd: string | null; actualStart: string | null; actualEnd: string | null; varianceDays: number | null };
  scope: { tasks: number; tasksDone: number; plannedPoints: number; deliveredPoints: number; crsApproved: number; crManDays: number };
  milestones: { name: string; planned: string | null; actual: string | null; status: string; signoff: string | null; paymentPct: number | null; invoice: string | null }[];
  money: { currency: string; contractValue: number; invoiced: number; collected: number; outstanding: number };
  delivery: { sprints: number; finalSpi: number | null; effortIndex: number | null; rag: Rag };
  releases: { version: string; name: string; type: string; date: string | null; deployment: string; uatSignoff: string }[];
  uat: { cases: number; passed: number; failed: number; notRun: number; defects: number; openDefects: number; criticalDefects: number };
  risks: { raised: number; realised: { type: string; description: string; status: string }[]; stillOpen: number };
  team: { name: string; role: string | null }[];
  qms: { total: number; done: number; pct: number; evidenceMissing: number };
  closingChecklist: { text: string; status: string; date: string | null }[];
  lessons: { text: string; tags: string }[];
  /** Lessons marked internal: counted, never printed. */
  internalLessons: number;
  closure: { summary: string | null; satisfaction: string | null; certificateLink: string | null };
};

const DAY_MS = 86_400_000;

/** Days late (+) or early (−) against the planned end; null when either date is missing. */
export function scheduleVarianceDays(plannedEnd: Date | null, actualEnd: Date | null): number | null {
  if (!plannedEnd || !actualEnd) return null;
  const a = new Date(actualEnd);
  a.setHours(0, 0, 0, 0);
  const p = new Date(plannedEnd);
  p.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - p.getTime()) / DAY_MS);
}

export function closingReportFileName(projectName: string, generatedAt: string): string {
  const safe = projectName.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Project";
  return `${safe}-Closure-Report-${generatedAt.slice(0, 10)}.docx`;
}

const STATUS_TEXT: Record<string, string> = { COMPLETED: "Completed", NOT_STARTED: "Not started", IN_PROGRESS: "In progress", AT_RISK: "At risk", DELAYED: "Delayed", BLOCKED: "Blocked", NOT_APPLICABLE: "N/A" };
const money = (n: number, currency: string) => `${currency} ${Math.round(n).toLocaleString("en-US")}`;
const pct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
const num = (n: number | null, d = 2) => (n == null ? "—" : n.toFixed(d));

function variance(days: number | null): string {
  if (days == null) return "—";
  if (days === 0) return "on the planned date";
  return days > 0 ? `${days} day${days === 1 ? "" : "s"} late` : `${-days} day${days === -1 ? "" : "s"} early`;
}

function paragraphs(text: string | null, missing: string): string {
  if (!text?.trim()) return para([{ text: missing, color: "B45309" }]);
  return text
    .trim()
    .split(/\n{2,}/)
    .map((p) => para(p))
    .join("");
}

export function closingReportBody(d: ClosingReportData): string {
  const out: string[] = [];
  out.push(para(`${d.project.name} — Project Closure Report`, "Title"));
  out.push(
    para([
      { text: "Client: ", bold: true },
      { text: d.project.client ?? "—" },
      { text: "    PM: ", bold: true },
      { text: d.project.pms.join(", ") || "—" },
      { text: "    Type: ", bold: true },
      { text: [d.project.projectType, d.project.practiceArea, d.project.technology].filter(Boolean).join(" · ") || "—" },
    ])
  );

  out.push(para("Summary", "Heading2"), paragraphs(d.closure.summary, "Add the summary on the Reports tab's closure form."));

  out.push(para("Schedule", "Heading2"));
  out.push(
    table(
      ["", "Planned", "Actual"],
      [
        ["Start", fmtDate(d.schedule.plannedStart), fmtDate(d.schedule.actualStart)],
        ["End", fmtDate(d.schedule.plannedEnd), fmtDate(d.schedule.actualEnd)],
        ["Variance", "", variance(d.schedule.varianceDays)],
      ],
      [2400, 3300, 3300]
    )
  );

  out.push(para("Scope and delivery", "Heading2"));
  out.push(
    table(
      ["Measure", "Value"],
      [
        ["WBS tasks done", `${d.scope.tasksDone} of ${d.scope.tasks}`],
        ["Story points delivered", `${num(d.scope.deliveredPoints, 1)} of ${num(d.scope.plannedPoints, 1)}`],
        ["Approved change requests", `${d.scope.crsApproved} (${num(d.scope.crManDays, 1)} billable man-days)`],
        ["Sprints", String(d.delivery.sprints)],
        ["Final SPI", num(d.delivery.finalSpi)],
        ["Effort index", num(d.delivery.effortIndex)],
        ["Health at closure", ragText(d.delivery.rag)],
      ],
      [4200, 4800]
    )
  );

  out.push(
    section(
      "Milestones and client sign-off",
      table(
        ["Milestone", "Planned", "Actual", "Status", "Sign-off", "Payment"],
        d.milestones.map((m) => [m.name, fmtDate(m.planned), fmtDate(m.actual), STATUS_TEXT[m.status] ?? m.status, m.signoff ?? "—", m.paymentPct != null ? `${pct(m.paymentPct)} · ${m.invoice ?? "—"}` : "—"]),
        [2600, 1200, 1200, 1300, 1200, 1500]
      ),
      "No client milestones were recorded.",
      d.milestones.length === 0
    )
  );

  out.push(para("Commercials", "Heading2"));
  out.push(
    table(
      ["", "Amount"],
      [
        ["Contract value", money(d.money.contractValue, d.money.currency)],
        ["Collected (paid)", money(d.money.collected, d.money.currency)],
        ["Invoiced, awaiting payment", money(d.money.invoiced, d.money.currency)],
        ["Not yet invoiced", money(d.money.outstanding, d.money.currency)],
      ],
      [4200, 4800]
    )
  );

  out.push(
    section(
      "Releases",
      table(
        ["Version", "Name", "Type", "Date", "Deployment", "UAT sign-off"],
        d.releases.map((r) => [r.version, r.name, r.type, fmtDate(r.date), r.deployment, r.uatSignoff]),
        [1100, 2600, 1200, 1300, 1400, 1400]
      ),
      "No releases were recorded.",
      d.releases.length === 0
    )
  );

  out.push(para("UAT", "Heading2"));
  out.push(
    para(
      d.uat.cases === 0 && d.uat.defects === 0
        ? "No UAT cases or defects were recorded."
        : `${d.uat.cases} test cases: ${d.uat.passed} passed, ${d.uat.failed} failed, ${d.uat.notRun} not run. ${d.uat.defects} defects logged; ${d.uat.openDefects} still open (${d.uat.criticalDefects} critical).`
    )
  );

  out.push(
    section(
      "Risks and issues",
      para(`${d.risks.raised} raised; ${d.risks.stillOpen} still open at closure.`) +
        (d.risks.realised.length ? para("Realised risks and issues:") + d.risks.realised.map((r) => bullet(`${r.type}: ${r.description} (${r.status})`)).join("") : ""),
      "No risks or issues were logged.",
      d.risks.raised === 0
    )
  );

  out.push(
    section(
      "Team",
      table(["Name", "Role"], d.team.map((t) => [t.name, t.role ?? "—"]), [4500, 4500]),
      "No team engagements were recorded.",
      d.team.length === 0
    )
  );

  out.push(para("Quality (QMS)", "Heading2"));
  out.push(para(`${d.qms.done} of ${d.qms.total} QMS criteria met (${pct(d.qms.pct)}); ${d.qms.evidenceMissing} completed without full evidence.`));

  out.push(
    section(
      "Closing checklist",
      table(["Item", "Status", "Date"], d.closingChecklist.map((c) => [c.text, STATUS_TEXT[c.status] ?? c.status, fmtDate(c.date)]), [5600, 1700, 1700]),
      "No closing checklist items.",
      d.closingChecklist.length === 0
    )
  );

  out.push(para("Customer satisfaction", "Heading2"), paragraphs(d.closure.satisfaction, "Survey result not recorded yet."));
  out.push(para("Lessons learned", "Heading2"), d.lessons.length ? d.lessons.map((l) => bullet(l.tags ? `${l.text} (${l.tags})` : l.text)).join("") : paragraphs(null, "Lessons learned not recorded yet."));
  out.push(
    para("Completion certificate", "Heading2"),
    d.closure.certificateLink ? para(d.closure.certificateLink) : para([{ text: "Not received yet.", color: "B45309" }])
  );

  out.push(para([{ text: `Generated by the PM Portal on ${fmtDate(d.generatedAt)}.`, color: "94A3B8", size: 16 }]));
  return out.join("");
}

export function buildClosingReportDocx(d: ClosingReportData): Buffer {
  return docxPackage(closingReportBody(d));
}

/** What's still missing before the report is ready to send — shown on the Reports tab. */
export function closingGaps(d: Pick<ClosingReportData, "closure" | "lessons" | "internalLessons" | "uat" | "money" | "risks">): string[] {
  const gaps: string[] = [];
  if (!d.closure.summary?.trim()) gaps.push("the summary");
  if (d.lessons.length + d.internalLessons === 0) gaps.push("lessons learned");
  if (!d.closure.satisfaction?.trim()) gaps.push("the customer satisfaction result");
  if (!d.closure.certificateLink?.trim()) gaps.push("the completion certificate link");
  if (d.uat.openDefects > 0) gaps.push(`${d.uat.openDefects} open UAT defect(s)`);
  if (d.money.outstanding > 0.5 || d.money.invoiced > 0.5) gaps.push("payments not yet collected");
  if (d.risks.stillOpen > 0) gaps.push(`${d.risks.stillOpen} risk(s) or issue(s) still open`);
  return gaps;
}
