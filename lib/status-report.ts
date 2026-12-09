// Project status report: the snapshot it's built from and the .docx it
// becomes. Pure (no DB) — tested in status-report.test.ts. The data comes
// from lib/status-report-data.ts; generation, storage and the weekly job live
// in lib/status-report-service.ts.
//
// The report is written for the client and BS23 management, so it carries no
// money figures and no internal notes.

import { bullet, docxPackage, para, section, table } from "@/lib/docx-writer";
import { RAG_LABELS, type Rag } from "@/lib/rag";

export type StatusReportData = {
  version: 1;
  generatedAt: string;
  period: { start: string; end: string };
  project: { name: string; client: string | null; pms: string[]; startDate: string | null; endDate: string | null; plannedEnd: string | null };
  rag: Rag;
  healthReasons: string[];
  progress: {
    overallPct: number;
    deliveryPct: number | null;
    stage: string;
    donePoints: number;
    totalPoints: number;
    spi: number | null;
    effortIndex: number | null;
    sprint: { state: "RUNNING" | "NEXT"; name: string; startDate: string; endDate: string; plannedPoints?: number; earnedPoints?: number } | null;
  };
  completed: { checklist: { text: string; checklist: string; date: string }[]; milestones: { name: string; date: string }[]; sprints: { name: string; earned: number; planned: number }[] };
  comingUp: { milestones: { name: string; due: string | null }[]; checklist: { text: string; checklist: string; due: string }[] };
  risks: { type: string; description: string; rating: string; owner: string | null; mitigation: string | null; escalated: boolean }[];
  dependencies: { description: string; responsible: string | null; expected: string | null; priority: string }[];
  actions: { description: string; owner: string | null; due: string | null; overdue: boolean }[];
  changeRequests: { code: string; title: string; status: string }[];
  commentary: string | null;
};

const DAY_MS = 86_400_000;

/** The default period: the 7 days ending today (local dates, inclusive). */
export function defaultPeriod(today: Date): { start: Date; end: Date } {
  const end = new Date(today);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end.getTime() - 6 * DAY_MS);
  return { start, end };
}

/** True when `d` falls inside [start, end], comparing whole days. */
export function inPeriod(d: Date | null | undefined, start: Date, end: Date): boolean {
  if (!d) return false;
  const t = new Date(d);
  t.setHours(0, 0, 0, 0);
  const endOfDay = new Date(end);
  endOfDay.setHours(0, 0, 0, 0);
  const s = new Date(start);
  s.setHours(0, 0, 0, 0);
  return t.getTime() >= s.getTime() && t.getTime() <= endOfDay.getTime();
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// Same wording as everywhere else in the portal (lib/rag.ts).
const RAG_COLOR: Record<Rag, string> = { GREEN: "15803D", AMBER: "B45309", RED: "B91C1C", NONE: "64748B" };

export function ragText(rag: Rag): string {
  return RAG_LABELS[rag];
}

export function reportFileName(projectName: string, periodEnd: string): string {
  const safe = projectName.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "Project";
  return `${safe}-Status-Report-${periodEnd.slice(0, 10)}.docx`;
}

const pct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
const num = (n: number | null, digits = 2) => (n == null ? "—" : n.toFixed(digits));

/** The report's document.xml body. */
export function statusReportBody(d: StatusReportData): string {
  const out: string[] = [];
  out.push(para(`${d.project.name} — Project Status Report`, "Title"));
  out.push(
    para([
      { text: "Period: ", bold: true },
      { text: `${fmtDate(d.period.start)} – ${fmtDate(d.period.end)}` },
      { text: "    Client: ", bold: true },
      { text: d.project.client ?? "—" },
      { text: "    PM: ", bold: true },
      { text: d.project.pms.join(", ") || "—" },
    ])
  );
  out.push(
    para([
      { text: "Overall status: ", bold: true },
      { text: ragText(d.rag), bold: true, color: RAG_COLOR[d.rag] },
      ...(d.healthReasons.length ? [{ text: ` (${d.healthReasons.join("; ")})` }] : []),
    ])
  );

  if (d.commentary?.trim()) out.push(para("PM commentary", "Heading2"), ...d.commentary.trim().split(/\n{2,}/).map((p) => para(p)));

  out.push(para("Progress", "Heading2"));
  const sprintLine = d.progress.sprint
    ? d.progress.sprint.state === "RUNNING"
      ? `${d.progress.sprint.name} (running, ends ${fmtDate(d.progress.sprint.endDate)}): ${num(d.progress.sprint.earnedPoints ?? 0, 1)} of ${num(d.progress.sprint.plannedPoints ?? 0, 1)} SP earned`
      : `${d.progress.sprint.name} (starts ${fmtDate(d.progress.sprint.startDate)})`
    : "No sprint running";
  out.push(
    table(
      ["Measure", "Value"],
      [
        ["Current stage", d.progress.stage],
        ["Governance checklist complete", pct(d.progress.overallPct)],
        ["Delivery complete (story points)", `${pct(d.progress.deliveryPct)} (${num(d.progress.donePoints, 1)} of ${num(d.progress.totalPoints, 1)} SP)`],
        ["Schedule performance (SPI)", num(d.progress.spi)],
        ["Effort index", num(d.progress.effortIndex)],
        ["Sprint", sprintLine],
        ["Planned end", fmtDate(d.project.plannedEnd ?? d.project.endDate)],
      ],
      [3600, 5400]
    )
  );

  const done = d.completed;
  out.push(
    section(
      "Completed this period",
      [
        ...done.milestones.map((m) => bullet(`Milestone: ${m.name} (${fmtDate(m.date)})`)),
        ...done.sprints.map((s) => bullet(`Sprint closed: ${s.name}, ${num(s.earned, 1)} of ${num(s.planned, 1)} SP earned`)),
        ...done.checklist.map((c) => bullet(`${c.text} (${c.checklist}, ${fmtDate(c.date)})`)),
      ].join(""),
      "Nothing was completed in this period.",
      done.milestones.length + done.sprints.length + done.checklist.length === 0
    )
  );

  out.push(
    section(
      "Coming up",
      [...d.comingUp.milestones.map((m) => bullet(`Milestone: ${m.name} (due ${fmtDate(m.due)})`)), ...d.comingUp.checklist.map((c) => bullet(`${c.text} (${c.checklist}, due ${fmtDate(c.due)})`))].join(""),
      "Nothing is scheduled for the next two weeks.",
      d.comingUp.milestones.length + d.comingUp.checklist.length === 0
    )
  );

  out.push(
    section(
      "Key risks and issues",
      table(
        ["Type", "Description", "Rating", "Owner", "Mitigation"],
        d.risks.map((r) => [r.type + (r.escalated ? " (escalated)" : ""), r.description, r.rating, r.owner ?? "—", r.mitigation ?? "—"]),
        [1100, 3200, 1100, 1300, 2300]
      ),
      "No open high risks or issues.",
      d.risks.length === 0
    )
  );

  out.push(
    section(
      "Overdue dependencies",
      table(
        ["Dependency", "Waiting on", "Expected", "Priority"],
        d.dependencies.map((x) => [x.description, x.responsible ?? "—", fmtDate(x.expected), x.priority]),
        [4200, 2000, 1500, 1300]
      ),
      "No overdue dependencies.",
      d.dependencies.length === 0
    )
  );

  out.push(
    section(
      "Open action items",
      table(
        ["Action", "Owner", "Due"],
        d.actions.map((a) => [a.description, a.owner ?? "—", `${fmtDate(a.due)}${a.overdue ? " (overdue)" : ""}`]),
        [5400, 1800, 1800]
      ),
      "No open action items.",
      d.actions.length === 0
    )
  );

  out.push(
    section(
      "Change requests raised or updated",
      table(["CR", "Title", "Status"], d.changeRequests.map((c) => [c.code, c.title, c.status]), [1200, 5800, 2000]),
      "No change requests in this period.",
      d.changeRequests.length === 0
    )
  );

  out.push(para([{ text: `Generated by the PM Portal on ${fmtDate(d.generatedAt)}.`, color: "94A3B8", size: 16 }]));
  return out.join("");
}

/** The finished .docx, A4 portrait. */
export function buildStatusReportDocx(d: StatusReportData): Buffer {
  return docxPackage(statusReportBody(d));
}
