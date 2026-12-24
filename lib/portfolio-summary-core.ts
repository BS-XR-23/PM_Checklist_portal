// The Portfolio's Summary tab: a report for a period ("what happened this
// month, against last month"), where the Overview is the live picture. Pure
// (no DB): lib/portfolio-summary.ts loads plain lists and passes them here;
// tested in portfolio-summary-core.test.ts.
//
// Dates are calendar days in UTC (yyyy-mm-dd), the way the portal stores
// milestone, release and risk dates; "today" is the app's time zone's date.

import type { PresalesLostReason, PresalesOutcome } from "@prisma/client";
import { trancheAmount } from "@/lib/calculations";
import { isMilestoneDone, milestoneDueDate } from "@/lib/milestones";
import { isOpenHighThreat } from "@/lib/risks";
import { LOST_REASON_LABELS } from "@/lib/presales-stage";
import type { Rag } from "@/lib/rag";

// ---------------------------------------------------------------------------
// The period
// ---------------------------------------------------------------------------

export const SUMMARY_PERIODS = [
  { key: "month", label: "This month" },
  { key: "last-month", label: "Last month" },
  { key: "quarter", label: "This quarter" },
  { key: "last-quarter", label: "Last quarter" },
  { key: "custom", label: "Custom" },
] as const;
export type SummaryPeriodKey = (typeof SUMMARY_PERIODS)[number]["key"];

/** yyyy-mm-dd, `to` exclusive. */
export type Range = { from: string; to: string };
export type SummaryPeriod = {
  key: SummaryPeriodKey;
  label: string;
  range: Range;
  /** The same length just before, to compare with. */
  prev: Range;
  prevLabel: string;
  /** The period hasn't ended: its health is today's, not a snapshot's. */
  current: boolean;
  /** Why a custom range wasn't used, if it wasn't. */
  error?: string;
};

export const MAX_CUSTOM_DAYS = 366;
const DAY_MS = 86_400_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => ymd(new Date(utc(s).getTime() + n * DAY_MS));
const monthStart = (y: number, m: number) => ymd(new Date(Date.UTC(y, m, 1)));
const isYmd = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s).getTime()) && ymd(utc(s)) === s;
const shortDay = (s: string, year = false) => `${Number(s.slice(8, 10))} ${MONTHS[Number(s.slice(5, 7)) - 1].slice(0, 3)}${year ? ` ${s.slice(0, 4)}` : ""}`;

function monthPeriod(y: number, m: number): { range: Range; label: string } {
  return { range: { from: monthStart(y, m), to: monthStart(y, m + 1) }, label: `${MONTHS[((m % 12) + 12) % 12]} ${new Date(Date.UTC(y, m, 1)).getUTCFullYear()}` };
}
function quarterPeriod(y: number, q: number): { range: Range; label: string } {
  const d = new Date(Date.UTC(y, q * 3, 1));
  const year = d.getUTCFullYear();
  const qq = Math.floor(d.getUTCMonth() / 3);
  return { range: { from: monthStart(year, qq * 3), to: monthStart(year, qq * 3 + 3) }, label: `Q${qq + 1} ${year} (${MONTHS[qq * 3].slice(0, 3)}–${MONTHS[qq * 3 + 2].slice(0, 3)})` };
}

/**
 * The period a query asks for: this month (the default), last month, this or
 * last quarter, or a custom range (inclusive `to`, at most a year). A custom
 * range that doesn't make sense falls back to this month with an `error`.
 */
export function summaryPeriod(q: { period?: string; from?: string; to?: string }, todayYmd: string): SummaryPeriod {
  const y = Number(todayYmd.slice(0, 4));
  const m = Number(todayYmd.slice(5, 7)) - 1;
  const key = (SUMMARY_PERIODS.some((p) => p.key === q.period) ? q.period : "month") as SummaryPeriodKey;
  const build = (k: SummaryPeriodKey, cur: { range: Range; label: string }, before: { range: Range; label: string }, error?: string): SummaryPeriod => ({
    key: k,
    label: cur.label,
    range: cur.range,
    prev: before.range,
    prevLabel: before.label,
    current: cur.range.to > todayYmd,
    ...(error ? { error } : {}),
  });
  const month = () => build("month", monthPeriod(y, m), monthPeriod(y, m - 1));
  const qn = Math.floor(m / 3);
  switch (key) {
    case "last-month":
      return build(key, monthPeriod(y, m - 1), monthPeriod(y, m - 2));
    case "quarter":
      return build(key, quarterPeriod(y, qn), quarterPeriod(y, qn - 1));
    case "last-quarter":
      return build(key, quarterPeriod(y, qn - 1), quarterPeriod(y, qn - 2));
    case "custom": {
      if (!isYmd(q.from) || !isYmd(q.to)) return { ...month(), error: "Pick a start and an end date for a custom range." };
      if (q.to < q.from) return { ...month(), error: "The end date is before the start date." };
      const to = addDays(q.to, 1);
      const days = Math.round((utc(to).getTime() - utc(q.from).getTime()) / DAY_MS);
      if (days > MAX_CUSTOM_DAYS) return { ...month(), error: `A custom range can be at most ${MAX_CUSTOM_DAYS} days.` };
      const sameYear = q.from.slice(0, 4) === q.to.slice(0, 4);
      return build(
        key,
        { range: { from: q.from, to }, label: `${shortDay(q.from, !sameYear)} – ${shortDay(q.to, true)}` },
        { range: { from: addDays(q.from, -days), to: q.from }, label: `the ${days} day${days === 1 ? "" : "s"} before` }
      );
    }
    default:
      return month();
  }
}

const inRange = (d: Date | null | undefined, r: Range) => !!d && ymd(d) >= r.from && ymd(d) < r.to;

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

export type SummaryMilestone = {
  name: string;
  status: string;
  plannedDate: Date | null;
  forecastDate: Date | null;
  actualDate: Date | null;
  /** invoicedAt and paidAt are null on payments billed before the portal kept them. */
  payment: { paymentPct: number; invoiceStatus: string; invoicedAt?: Date | null; paidAt?: Date | null } | null;
};
export type SummaryProject = {
  id: string;
  name: string;
  active: boolean;
  startDate: Date | null;
  endDate: Date | null;
  contractValue: number;
  /** Today's health and Governance % (lib/portfolio-data.ts). */
  rag: Rag;
  reasons: string[];
  governancePct: number;
  milestones: SummaryMilestone[];
};
export type SummarySnapshot = { projectId: string; weekOf: string; rag: Rag; reasons: string[]; governancePct: number };
export type SummaryDeal = { createdAt: Date; closedAt: Date | null; outcome: PresalesOutcome; valueUsd: number; lostReasonCategory: PresalesLostReason | null };
export type SummaryInput = {
  period: SummaryPeriod;
  todayYmd: string;
  projects: SummaryProject[];
  snapshots: SummarySnapshot[];
  releases: { projectId: string; releaseDate: Date | null; type: string; deploymentStatus: string }[];
  risks: { projectId: string; type: string; status: string; probability: string; impact: string; dateRaised: Date | null; escalatedAt: Date | null }[];
  actions: { projectId: string; status: string; dueDate: Date | null; escalatedAt: Date | null }[];
  reviews: { projectId: string; prKey: string; createdAt: Date; failedRequired: number }[];
  /** Null when the viewer may not see presales. */
  presales: null | {
    deals: SummaryDeal[];
    openCount: number;
    openValueUsd: number;
    weightedValueUsd: number;
    expectedWins: { count: number; weightedUsd: number };
    stuck: number;
  };
};

/** This period's figure and the one before (null when there's nothing to compare with). */
export type Compare = { now: number; before: number | null };
export type RagCounts = { GREEN: number; AMBER: number; RED: number; NONE: number };
export type UpcomingMilestone = { projectId: string; projectName: string; name: string; date: string };
export type AttentionRow = { projectId: string; name: string; from: Rag; to: Rag; reasons: string[] };

export type SummaryReport = {
  headline: {
    activeProjects: number;
    started: Compare;
    plannedToEnd: number;
    health: RagCounts;
    /** Null when no project has a snapshot from the period before. */
    healthBefore: RagCounts | null;
    /** Active projects without a snapshot to compare with. */
    unknownBefore: number;
  };
  delivery: {
    due: Compare;
    met: Compare;
    late: Compare;
    missed: Compare;
    /** Due later in this period, not done yet. */
    stillToCome: number;
    /** Due in the period and re-forecast to a later date. */
    reforecast: number;
    releases: Compare;
    productionReleases: Compare;
    comingUp: UpcomingMilestone[];
  };
  money: {
    planned: Compare;
    earned: Compare;
    /** Of what was earned in the period, invoiced or paid since. */
    earnedInvoiced: number;
    /** Tranches invoiced in the period, by invoice date. */
    invoiced: Compare;
    /** Tranches paid in the period, by paid date. */
    collected: Compare;
    /** Billed tranches (any period) with no invoice date, so in neither figure; and paid ones with no paid date. */
    undated: { invoiced: number; paid: number };
    readyToInvoice: { amount: number; count: number };
    awaitingPayment: number;
  };
  presales: null | {
    newLeads: Compare;
    won: Compare;
    wonValue: Compare;
    lost: Compare;
    lostValue: number;
    winRate: { now: number | null; before: number | null };
    topLostReason: { label: string; count: number } | null;
    openCount: number;
    openValueUsd: number;
    weightedValueUsd: number;
    expectedWins: { count: number; weightedUsd: number };
    stuck: number;
  };
  risk: {
    newHighRisks: Compare;
    escalations: Compare;
    overdueActions: number;
    reviewedPrs: Compare;
    failedReviews: Compare;
    governance: { now: number | null; before: number | null };
  };
  attention: AttentionRow[];
};

const RAG_RANK: Record<Rag, number | null> = { GREEN: 0, AMBER: 1, RED: 2, NONE: null };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const avg = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);
const counts = (rags: Rag[]): RagCounts => ({ GREEN: rags.filter((r) => r === "GREEN").length, AMBER: rags.filter((r) => r === "AMBER").length, RED: rags.filter((r) => r === "RED").length, NONE: rags.filter((r) => r === "NONE").length });
const COMING_UP_DAYS = 30;
const COMING_UP_MAX = 8;

/** Each project's newest snapshot within the range. */
function lastSnapshots(snapshots: SummarySnapshot[], r: Range): Map<string, SummarySnapshot> {
  const last = new Map<string, SummarySnapshot>();
  for (const s of snapshots) {
    if (s.weekOf < r.from || s.weekOf >= r.to) continue;
    const seen = last.get(s.projectId);
    if (!seen || s.weekOf > seen.weekOf) last.set(s.projectId, s);
  }
  return last;
}

export function buildSummaryReport(input: SummaryInput): SummaryReport {
  const { period, todayYmd } = input;
  const { range, prev } = period;
  const both = (f: (r: Range) => number, hasBefore = true): Compare => ({ now: f(range), before: hasBefore ? f(prev) : null });
  const active = input.projects.filter((p) => p.active);
  const activeIds = new Set(active.map((p) => p.id));

  // Health at the end of each period: today's while the period runs, else its last weekly snapshot.
  const endSnap = lastSnapshots(input.snapshots, range);
  const prevSnap = lastSnapshots(input.snapshots, prev);
  const end = new Map(active.map((p) => [p.id, period.current ? { rag: p.rag, reasons: p.reasons, governancePct: p.governancePct } : (endSnap.get(p.id) ?? null)] as const));
  const known = active.filter((p) => end.get(p.id));
  const before = active.filter((p) => prevSnap.has(p.id));
  // Governance is compared over the same projects: those with a figure at the end of both periods.
  const inBoth = known.filter((p) => prevSnap.has(p.id));

  // Milestones, by the date they were planned for (re-forecasting doesn't move them out of the period).
  const milestones = input.projects.flatMap((p) => p.milestones.filter((m) => m.status !== "NOT_APPLICABLE").map((m) => ({ ...m, project: p })));
  const planned = (m: SummaryMilestone) => m.plannedDate ?? milestoneDueDate(m);
  const dueIn = (r: Range) => milestones.filter((m) => inRange(planned(m), r));
  const onTime = (m: SummaryMilestone) => !m.actualDate || ymd(m.actualDate) <= ymd(planned(m)!);
  const missedBy = (r: Range) => {
    const cutoff = r.to < todayYmd ? r.to : todayYmd;
    return dueIn(r).filter((m) => !isMilestoneDone(m) && ymd(planned(m)!) < cutoff).length;
  };
  const deployed = (r: Range, production = false) => input.releases.filter((x) => x.deploymentStatus === "Deployed" && inRange(x.releaseDate, r) && (!production || x.type === "PRODUCTION")).length;
  const comingFrom = range.to > todayYmd ? todayYmd : range.to;
  const comingTo = addDays(comingFrom, COMING_UP_DAYS);
  const comingUp = milestones
    .filter((m) => activeIds.has(m.project.id) && !isMilestoneDone(m))
    .map((m) => ({ m, due: milestoneDueDate(m) }))
    .filter((x): x is { m: (typeof milestones)[number]; due: Date } => !!x.due && ymd(x.due) >= comingFrom && ymd(x.due) < comingTo)
    .sort((a, b) => a.due.getTime() - b.due.getTime())
    .slice(0, COMING_UP_MAX)
    .map(({ m, due }) => ({ projectId: m.project.id, projectName: m.project.name, name: m.name, date: ymd(due) }));

  // Money: payment tranches on milestones, by plan and by completion.
  const tranche = (m: (typeof milestones)[number]) => (m.payment && m.payment.paymentPct > 0 ? trancheAmount(m.project.contractValue, m.payment.paymentPct) : 0);
  const earnedIn = (r: Range) => milestones.filter((m) => isMilestoneDone(m) && inRange(m.actualDate, r));
  const activeTranches = milestones.filter((m) => activeIds.has(m.project.id) && tranche(m) > 0);
  const ready = activeTranches.filter((m) => isMilestoneDone(m) && m.payment!.invoiceStatus === "Not Invoiced");
  // Invoiced and collected: by the payment's own dates, every project (like earned).
  const billed = milestones.filter((m) => tranche(m) > 0 && m.payment!.invoiceStatus !== "Not Invoiced");
  const paid = billed.filter((m) => m.payment!.invoiceStatus === "Paid");
  const invoicedIn = (r: Range) => billed.filter((m) => inRange(m.payment!.invoicedAt, r));
  const collectedIn = (r: Range) => paid.filter((m) => inRange(m.payment!.paidAt, r));

  // Code reviews: the newest review of each pull request saved in the period.
  const latestPrs = (r: Range) => {
    const latest = new Map<string, SummaryInput["reviews"][number]>();
    for (const x of input.reviews) {
      if (!inRange(x.createdAt, r)) continue;
      const key = `${x.projectId}\n${x.prKey}`;
      const seen = latest.get(key);
      if (!seen || x.createdAt > seen.createdAt) latest.set(key, x);
    }
    return [...latest.values()];
  };

  const deals = input.presales?.deals ?? [];
  const closed = (r: Range, outcome: PresalesOutcome) => deals.filter((d) => d.outcome === outcome && inRange(d.closedAt, r));
  const winRate = (r: Range) => {
    const w = closed(r, "WON").length;
    const l = closed(r, "LOST").length;
    return w + l ? w / (w + l) : null;
  };
  const reasons = new Map<string, number>();
  for (const d of closed(range, "LOST")) if (d.lostReasonCategory) reasons.set(d.lostReasonCategory, (reasons.get(d.lostReasonCategory) ?? 0) + 1);
  const top = [...reasons.entries()].sort((a, b) => b[1] - a[1])[0];

  const attention: AttentionRow[] = active
    .flatMap((p) => {
      const to = end.get(p.id);
      const from = prevSnap.get(p.id);
      const a = from ? RAG_RANK[from.rag] : null;
      const b = to ? RAG_RANK[to.rag] : null;
      return to && from && a !== null && b !== null && b > a ? [{ projectId: p.id, name: p.name, from: from.rag, to: to.rag, reasons: to.reasons }] : [];
    })
    .sort((x, y) => (RAG_RANK[y.to] ?? 0) - (RAG_RANK[x.to] ?? 0) || x.name.localeCompare(y.name));

  return {
    headline: {
      activeProjects: active.length,
      started: both((r) => input.projects.filter((p) => inRange(p.startDate, r)).length),
      plannedToEnd: input.projects.filter((p) => inRange(p.endDate, range)).length,
      health: counts(known.map((p) => end.get(p.id)!.rag)),
      healthBefore: before.length ? counts(before.map((p) => prevSnap.get(p.id)!.rag)) : null,
      unknownBefore: active.length - before.length,
    },
    delivery: {
      due: both((r) => dueIn(r).length),
      met: both((r) => dueIn(r).filter((m) => isMilestoneDone(m) && onTime(m)).length),
      late: both((r) => dueIn(r).filter((m) => isMilestoneDone(m) && !onTime(m)).length),
      missed: both(missedBy),
      stillToCome: dueIn(range).filter((m) => !isMilestoneDone(m) && ymd(planned(m)!) >= todayYmd).length,
      reforecast: dueIn(range).filter((m) => m.forecastDate && m.plannedDate && ymd(m.forecastDate) > ymd(m.plannedDate)).length,
      releases: both((r) => deployed(r)),
      productionReleases: both((r) => deployed(r, true)),
      comingUp,
    },
    money: {
      planned: both((r) => sum(dueIn(r).map(tranche))),
      earned: both((r) => sum(earnedIn(r).map(tranche))),
      earnedInvoiced: sum(earnedIn(range).filter((m) => m.payment && m.payment.invoiceStatus !== "Not Invoiced").map(tranche)),
      invoiced: both((r) => sum(invoicedIn(r).map(tranche))),
      collected: both((r) => sum(collectedIn(r).map(tranche))),
      undated: { invoiced: billed.filter((m) => !m.payment!.invoicedAt).length, paid: paid.filter((m) => !m.payment!.paidAt).length },
      readyToInvoice: { amount: sum(ready.map(tranche)), count: ready.length },
      awaitingPayment: sum(activeTranches.filter((m) => m.payment!.invoiceStatus === "Invoiced").map(tranche)),
    },
    presales: input.presales && {
      newLeads: both((r) => deals.filter((d) => inRange(d.createdAt, r)).length),
      won: both((r) => closed(r, "WON").length),
      wonValue: both((r) => sum(closed(r, "WON").map((d) => d.valueUsd))),
      lost: both((r) => closed(r, "LOST").length),
      lostValue: sum(closed(range, "LOST").map((d) => d.valueUsd)),
      winRate: { now: winRate(range), before: winRate(prev) },
      topLostReason: top ? { label: LOST_REASON_LABELS[top[0] as PresalesLostReason], count: top[1] } : null,
      openCount: input.presales.openCount,
      openValueUsd: input.presales.openValueUsd,
      weightedValueUsd: input.presales.weightedValueUsd,
      expectedWins: input.presales.expectedWins,
      stuck: input.presales.stuck,
    },
    risk: {
      newHighRisks: both((r) => input.risks.filter((x) => inRange(x.dateRaised, r) && isOpenHighThreat({ ...x, status: "Open" })).length),
      escalations: both((r) => input.risks.filter((x) => inRange(x.escalatedAt, r)).length + input.actions.filter((x) => inRange(x.escalatedAt, r)).length),
      overdueActions: input.actions.filter((x) => activeIds.has(x.projectId) && x.status !== "Done" && x.dueDate && ymd(x.dueDate) < todayYmd).length,
      reviewedPrs: both((r) => latestPrs(r).length),
      failedReviews: both((r) => latestPrs(r).filter((x) => x.failedRequired > 0).length),
      governance: inBoth.length
        ? { now: avg(inBoth.map((p) => end.get(p.id)!.governancePct)), before: avg(inBoth.map((p) => prevSnap.get(p.id)!.governancePct)) }
        : { now: avg(known.map((p) => end.get(p.id)!.governancePct)), before: null },
    },
    attention,
  };
}

// ---------------------------------------------------------------------------
// The figures, labelled once for the page and the Excel download
// ---------------------------------------------------------------------------

export type FigureFormat = "count" | "money" | "pct" | "text";
export type SummaryFigure = {
  label: string;
  now: number | string | null;
  /** The period before; undefined when the figure isn't compared (a "today" figure). */
  before?: number | null;
  format: FigureFormat;
  hint?: string;
};
export type SummarySectionId = "headline" | "delivery" | "money" | "presales" | "risk";
export type SummarySection = { id: SummarySectionId; title: string; figures: SummaryFigure[] };

const cmp = (label: string, c: Compare, format: FigureFormat = "count", hint?: string): SummaryFigure => ({ label, now: c.now, before: c.before, format, ...(hint ? { hint } : {}) });
const one = (label: string, now: number | string | null, format: FigureFormat = "count", hint?: string): SummaryFigure => ({ label, now, format, ...(hint ? { hint } : {}) });

export const HEALTH_ORDER = ["GREEN", "AMBER", "RED", "NONE"] as const;
const HEALTH_NAMES: Record<Rag, string> = { GREEN: "Healthy", AMBER: "At Risk", RED: "Critical", NONE: "No data yet" };

/** The report as labelled figures, section by section (presales only when the report has it). */
/** What the viewer may see: money (the Sees money tick) and deal values (presales.money). */
export type SummaryView = { money: boolean; dealValues: boolean };
const FULL_VIEW: SummaryView = { money: true, dealValues: true };

/** A figure's hint, plus how many tranches it leaves out for want of a date. */
const undatedHint = (hint: string, n: number, which: "invoice" | "paid") =>
  n ? `${hint}; leaves out ${n} tranche${n === 1 ? "" : "s"} with no ${which} date` : hint;

export function summarySections(report: SummaryReport, view: SummaryView = FULL_VIEW): SummarySection[] {
  const { headline: h, delivery: d, money: m, presales: p, risk: r } = report;
  const sections: SummarySection[] = [
    {
      id: "headline",
      title: "Headline",
      figures: [
        one("Active projects", h.activeProjects, "count", "Today"),
        cmp("Projects started", h.started),
        one("Planned to end in the period", h.plannedToEnd),
        ...HEALTH_ORDER.map((k) => ({ label: `Health: ${HEALTH_NAMES[k]}`, now: h.health[k], before: h.healthBefore ? h.healthBefore[k] : null, format: "count" as const, hint: "Active projects, at the end of the period" })),
      ],
    },
    {
      id: "delivery",
      title: "Delivery",
      figures: [
        cmp("Milestones due", d.due, "count", "By planned date"),
        cmp("Done on time", d.met),
        cmp("Done late", d.late),
        cmp("Missed (not done, date passed)", d.missed),
        one("Still to come in the period", d.stillToCome),
        one("Re-forecast to a later date", d.reforecast),
        cmp("Releases deployed", d.releases),
        cmp("Of which to production", d.productionReleases),
      ],
    },
    ...(view.money ? [{
      id: "money" as const,
      title: "Money",
      figures: [
        cmp("Tranches due", m.planned, "money", "Milestones planned in the period"),
        cmp("Earned (milestones done)", m.earned, "money", "By the date the milestone was done"),
        one("Of that, invoiced or paid", m.earnedInvoiced, "money"),
        cmp("Invoiced", m.invoiced, "money", undatedHint("By invoice date", m.undated.invoiced, "invoice")),
        cmp("Collected", m.collected, "money", undatedHint("By the date it was paid", m.undated.paid, "paid")),
        one("Ready to invoice", m.readyToInvoice.amount, "money", `Today: ${m.readyToInvoice.count} milestone${m.readyToInvoice.count === 1 ? "" : "s"} done, not invoiced`),
        one("Invoiced, awaiting payment", m.awaitingPayment, "money", "Today"),
      ],
    }] : []),
  ];
  if (p) {
    sections.push({
      id: "presales",
      title: "Presales",
      figures: ([
        cmp("New leads", p.newLeads),
        cmp("Won", p.won),
        cmp("Won value", p.wonValue, "money", "USD"),
        cmp("Lost", p.lost),
        one("Lost value", p.lostValue, "money", "USD"),
        { label: "Win rate", now: p.winRate.now, before: p.winRate.before, format: "pct", hint: "Won ÷ (won + lost), closed in the period" },
        one("Top lost reason", p.topLostReason ? `${p.topLostReason.label} (${p.topLostReason.count})` : null, "text"),
        one("Open deals", p.openCount, "count", "Today"),
        one("Open value", p.openValueUsd, "money", "Today, USD"),
        one("Weighted value", p.weightedValueUsd, "money", "Today: value × stage win probability"),
        one("Expected wins, next 90 days", p.expectedWins.weightedUsd, "money", `Weighted, ${p.expectedWins.count} deal${p.expectedWins.count === 1 ? "" : "s"}`),
        one("Stuck deals", p.stuck, "count", "Today"),
      ] satisfies SummaryFigure[]).filter((f) => view.dealValues || f.format !== "money"),
    });
  }
  sections.push({
    id: "risk",
    title: "Risk & quality",
    figures: [
      cmp("New high risks", r.newHighRisks, "count", "Raised in the period, score 6 or more"),
      cmp("Escalations", r.escalations, "count", "Risks and action items"),
      one("Overdue action items", r.overdueActions, "count", "Today, active projects"),
      cmp("Pull requests reviewed", r.reviewedPrs),
      cmp("Failing a required check", r.failedReviews, "count", "The newest review of each pull request"),
      { label: "Average governance", now: r.governance.now, before: r.governance.before, format: "pct", hint: "Active projects, at the end of the period; compared over those with a figure in both" },
    ],
  });
  return sections;
}

const cell = (v: number | string | null | undefined, format: FigureFormat) => (v === null || v === undefined ? "" : format === "pct" && typeof v === "number" ? Math.round(v * 100) : format === "money" && typeof v === "number" ? Math.round(v) : v);

/** The Excel download: one sheet of figures, then what's coming up and who needs attention. */
export function summarySheets(period: SummaryPeriod, report: SummaryReport, view: SummaryView = FULL_VIEW): { name: string; rows: Record<string, unknown>[] }[] {
  const figures = summarySections(report, view).flatMap((s) =>
    s.figures.map((f) => ({
      Section: s.title,
      Figure: f.format === "pct" ? `${f.label} (%)` : f.format === "money" ? `${f.label} (USD)` : f.label,
      [period.label]: cell(f.now, f.format),
      [period.prevLabel]: f.before === undefined ? "" : cell(f.before, f.format),
      Note: f.hint ?? "",
    }))
  );
  const comingUp = report.delivery.comingUp.map((c) => ({ Due: c.date, Project: c.projectName, Milestone: c.name }));
  const attention = report.attention.map((a) => ({ Project: a.name, Was: HEALTH_NAMES[a.from], Now: HEALTH_NAMES[a.to], Reasons: a.reasons.join("; ") }));
  return [
    { name: "Summary", rows: figures },
    { name: "Coming up", rows: comingUp.length ? comingUp : [{ Due: "", Project: "No milestones due in the next 30 days", Milestone: "" }] },
    { name: "Got worse", rows: attention.length ? attention : [{ Project: "No project got worse", Was: "", Now: "", Reasons: "" }] },
  ];
}

/** The period's last day (its `to` is exclusive). */
export const lastDay = (r: Range) => addDays(r.to, -1);

/** The download's file name, e.g. Portfolio_Summary_2026-12-01_to_2026-12-31.xlsx. */
export const summaryFileName = (period: SummaryPeriod) => `Portfolio_Summary_${period.range.from}_to_${lastDay(period.range)}.xlsx`;

/** The query string for this period, for links (the export, the page). */
export function periodQuery(period: Pick<SummaryPeriod, "key" | "range">): string {
  if (period.key === "month") return "";
  const q = new URLSearchParams({ period: period.key });
  if (period.key === "custom") {
    q.set("from", period.range.from);
    q.set("to", lastDay(period.range));
  }
  return `?${q}`;
}
