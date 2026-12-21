// Presales dashboard (roadmap P2.1): funnel, value breakdowns, win rate,
// lost reasons, deal size, sales cycle, time in stage, forecast by close
// month and deal ageing. Pure (no DB): app/presales/dashboard/dashboard-view.tsx loads
// the deals and their stage history (PresalesStageChange, roadmap P1.2) and
// passes them here; tested in presales-dashboard.test.ts.

import type { PresalesForecastCategory, PresalesLeadType, PresalesLostReason, PresalesOutcome, PresalesSource, PresalesStage } from "@prisma/client";
import { STAGE_WIN_PROBABILITY } from "@/lib/presales-pipeline";
import { LEAD_TYPE_LABELS, LOST_REASON_LABELS, SOURCE_LABELS, STAGE_ORDER } from "@/lib/presales-stage";

const DAY_MS = 86_400_000;

export type StageChange = {
  at: Date;
  fromStage: PresalesStage | null;
  toStage: PresalesStage;
  fromOutcome: PresalesOutcome | null;
  toOutcome: PresalesOutcome;
  fromOnHold: boolean | null;
  toOnHold: boolean;
};

export type DashboardDeal = {
  id: string;
  name: string;
  client: string | null;
  stage: PresalesStage;
  outcome: PresalesOutcome;
  onHold: boolean;
  /** Estimated value in USD at the portal rate (lib/presales-pipeline.ts dealValueUsd). */
  valueUsd: number;
  expectedCloseDate: Date | null;
  createdAt: Date;
  closedAt: Date | null;
  lostReasonCategory: PresalesLostReason | null;
  source: PresalesSource | null;
  leadType: PresalesLeadType | null;
  practiceArea: string | null;
  industry: string | null;
  ownerName: string | null;
  forecastCategory: PresalesForecastCategory | null;
  /** Oldest first. */
  changes: StageChange[];
};

// --- Period ---------------------------------------------------------------

export const PERIODS = [
  { key: "6m", label: "Last 6 months", months: 6 },
  { key: "12m", label: "Last 12 months", months: 12 },
  { key: "24m", label: "Last 24 months", months: 24 },
  { key: "all", label: "All time", months: null },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];
export const DEFAULT_PERIOD: PeriodKey = "12m";

export function parsePeriod(value: string | undefined): PeriodKey {
  return PERIODS.some((p) => p.key === value) ? (value as PeriodKey) : DEFAULT_PERIOD;
}

/** The first day of the period: the 1st of the month, so month buckets are whole. Null = all time. */
export function periodStart(period: PeriodKey, today: Date): Date | null {
  const months = PERIODS.find((p) => p.key === period)!.months;
  if (months === null) return null;
  return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - (months - 1), 1));
}

const inPeriod = (d: Date | null, start: Date | null) => !!d && (!start || d >= start);

// --- Stage history ----------------------------------------------------------

type State = { at: Date; stage: PresalesStage; outcome: PresalesOutcome; onHold: boolean };

/**
 * The deal's states over time, oldest first. Starts at its creation row when
 * there is one; otherwise (history rebuilt from an older audit log) at
 * createdAt, in the state the first recorded change left from.
 */
export function dealTimeline(deal: DashboardDeal): State[] {
  const c = deal.changes;
  if (c.length === 0) return [{ at: deal.createdAt, stage: deal.stage, outcome: deal.outcome, onHold: deal.onHold }];
  const states: State[] = [];
  if (c[0].fromStage !== null || c[0].fromOutcome !== null) {
    states.push({ at: deal.createdAt, stage: c[0].fromStage ?? c[0].toStage, outcome: c[0].fromOutcome ?? "OPEN", onHold: c[0].fromOnHold ?? false });
  }
  for (const ch of c) states.push({ at: ch.at, stage: ch.toStage, outcome: ch.toOutcome, onHold: ch.toOnHold });
  return states;
}

const stageIndex = (s: PresalesStage) => STAGE_ORDER.indexOf(s);

/** The furthest stage the deal reached. A deal created at Proposal counts as having passed Lead and Qualifying. */
export function furthestStage(deal: DashboardDeal): PresalesStage {
  let best = stageIndex(deal.stage);
  for (const s of dealTimeline(deal)) best = Math.max(best, stageIndex(s.stage));
  return STAGE_ORDER[best];
}

/** When the deal entered the stage it's in now. */
export function enteredCurrentStage(deal: DashboardDeal): Date {
  const states = dealTimeline(deal);
  let entered = states[0].at;
  for (let i = 1; i < states.length; i++) if (states[i].stage !== states[i - 1].stage) entered = states[i].at;
  return entered;
}

export type StageStay = { stage: PresalesStage; days: number; endedAt: Date };

/**
 * Finished stays in a stage while the deal was open: from entering the stage
 * to leaving it (next stage, Won or Lost). Days on hold don't count.
 */
export function completedStays(deal: DashboardDeal): StageStay[] {
  const states = dealTimeline(deal);
  const stays: StageStay[] = [];
  let current: { stage: PresalesStage; ms: number } | null = null;
  for (let i = 0; i < states.length; i++) {
    const s = states[i];
    const next = states[i + 1];
    if (s.outcome !== "OPEN") {
      current = null;
      continue;
    }
    if (!current || current.stage !== s.stage) current = { stage: s.stage, ms: 0 };
    if (!next) break; // still in this stage: not finished
    if (!s.onHold) current.ms += Math.max(0, next.at.getTime() - s.at.getTime());
    if (next.stage !== s.stage || next.outcome !== "OPEN") {
      stays.push({ stage: s.stage, days: current.ms / DAY_MS, endedAt: next.at });
      current = null;
    }
  }
  return stays;
}

// --- Funnel -----------------------------------------------------------------

export type FunnelStep = {
  key: PresalesStage | "WON";
  label: string;
  /** Deals that reached this step. */
  reached: number;
  /** reached ÷ the previous step's reached; null for the first step. */
  conversion: number | null;
  /** Deals lost with this as their furthest stage. */
  lostHere: number;
};

/** Deals created in the period: how many reached each stage, and how many were won. */
export function funnel(deals: DashboardDeal[], start: Date | null, stageLabel: (s: PresalesStage) => string): FunnelStep[] {
  const cohort = deals.filter((d) => inPeriod(d.createdAt, start));
  const reached = STAGE_ORDER.map(() => 0);
  const lostHere = STAGE_ORDER.map(() => 0);
  let won = 0;
  for (const d of cohort) {
    const far = stageIndex(furthestStage(d));
    for (let i = 0; i <= far; i++) reached[i]++;
    if (d.outcome === "WON") won++;
    if (d.outcome === "LOST") lostHere[far]++;
  }
  const steps: FunnelStep[] = STAGE_ORDER.map((s, i) => ({
    key: s,
    label: stageLabel(s),
    reached: reached[i],
    conversion: i === 0 ? null : reached[i - 1] ? reached[i] / reached[i - 1] : null,
    lostHere: lostHere[i],
  }));
  const last = reached[reached.length - 1];
  steps.push({ key: "WON", label: "Won", reached: won, conversion: last ? won / last : null, lostHere: 0 });
  return steps;
}

// --- Value by dimension -------------------------------------------------------

export const DIMENSIONS = [
  { key: "stage", label: "Stage" },
  { key: "source", label: "Source" },
  { key: "leadType", label: "Lead type" },
  { key: "practiceArea", label: "Practice area" },
  { key: "industry", label: "Industry" },
  { key: "owner", label: "Deal owner" },
  { key: "client", label: "Client" },
] as const;
export type DimensionKey = (typeof DIMENSIONS)[number]["key"];

export type ValueRow = { key: string; label: string; count: number; valueUsd: number; weightedUsd: number };

/** Rows per breakdown before the rest fold into "Other". */
export const VALUE_ROWS_SHOWN = 6;

const tidy = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();

function dimensionOf(d: DashboardDeal, dim: DimensionKey, stageLabel: (s: PresalesStage) => string): { key: string; label: string } | null {
  switch (dim) {
    case "stage":
      return { key: d.stage, label: stageLabel(d.stage) };
    case "source":
      return d.source ? { key: d.source, label: SOURCE_LABELS[d.source] } : null;
    case "leadType":
      return d.leadType ? { key: d.leadType, label: LEAD_TYPE_LABELS[d.leadType] } : null;
    case "owner":
      return tidy(d.ownerName) ? { key: tidy(d.ownerName).toLowerCase(), label: tidy(d.ownerName) } : null;
    default: {
      const v = tidy(dim === "client" ? d.client : dim === "practiceArea" ? d.practiceArea : d.industry);
      // Same name ignoring case and spacing = same group (as client records do).
      return v ? { key: v.toLowerCase(), label: v } : null;
    }
  }
}

/**
 * Open deals grouped by one dimension, largest value first (stages keep their
 * order). Past VALUE_ROWS_SHOWN the rest fold into "Other"; deals without a
 * value for the dimension are "Not set".
 */
const capitals = (s: string) => (s.match(/[A-Z]/g) ?? []).length;

export function valueBy(deals: DashboardDeal[], dim: DimensionKey, stageLabel: (s: PresalesStage) => string, limit: number = VALUE_ROWS_SHOWN): ValueRow[] {
  const groups = new Map<string, ValueRow & { spellings: Map<string, number> }>();
  for (const d of deals) {
    if (d.outcome !== "OPEN") continue;
    const g = dimensionOf(d, dim, stageLabel) ?? { key: "", label: "Not set" };
    const row = groups.get(g.key) ?? { key: g.key, label: g.label, count: 0, valueUsd: 0, weightedUsd: 0, spellings: new Map() };
    row.count++;
    row.valueUsd += d.valueUsd;
    row.weightedUsd += d.valueUsd * STAGE_WIN_PROBABILITY[d.stage];
    row.spellings.set(g.label, (row.spellings.get(g.label) ?? 0) + 1);
    groups.set(g.key, row);
  }
  const rows: ValueRow[] = Array.from(groups.values()).map(({ spellings, ...r }) => ({
    ...r,
    // The spelling used most names the group; on a tie, the one with more capitals ("Acme" over "acme").
    label: Array.from(spellings).sort((a, b) => b[1] - a[1] || capitals(b[0]) - capitals(a[0]) || a[0].localeCompare(b[0]))[0][0],
  }));
  if (dim === "stage") return STAGE_ORDER.map((s) => rows.find((r) => r.key === s) ?? { key: s, label: stageLabel(s), count: 0, valueUsd: 0, weightedUsd: 0 });
  const notSet = rows.find((r) => r.key === "");
  const named = rows.filter((r) => r.key !== "").sort((a, b) => b.valueUsd - a.valueUsd || b.count - a.count || a.label.localeCompare(b.label));
  const shown = named.slice(0, limit);
  const rest = named.slice(limit);
  if (rest.length) {
    shown.push({
      key: "__other",
      label: `Other (${rest.length})`,
      count: rest.reduce((n, r) => n + r.count, 0),
      valueUsd: rest.reduce((n, r) => n + r.valueUsd, 0),
      weightedUsd: rest.reduce((n, r) => n + r.weightedUsd, 0),
    });
  }
  if (notSet) shown.push(notSet);
  return shown;
}

// --- Win rate over time, lost reasons, deal size, sales cycle ----------------------

export type WinRateBucket = { key: string; label: string; won: number; lost: number; winRate: number | null };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Closed deals by the month (periods up to 12 months) or quarter (longer) they closed in. */
export function winRateOverTime(deals: DashboardDeal[], start: Date | null, today: Date): WinRateBucket[] {
  const closed = deals.filter((d) => d.outcome !== "OPEN" && d.closedAt && inPeriod(d.closedAt, start));
  const first = start ?? closed.reduce<Date | null>((m, d) => (!m || d.closedAt! < m ? d.closedAt! : m), null);
  if (!first) return [];
  const months = (today.getUTCFullYear() - first.getUTCFullYear()) * 12 + today.getUTCMonth() - first.getUTCMonth() + 1;
  const quarterly = months > 12;
  const keyOf = (d: Date) => (quarterly ? `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}` : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  const buckets = new Map<string, WinRateBucket>();
  const cursor = new Date(Date.UTC(first.getUTCFullYear(), quarterly ? Math.floor(first.getUTCMonth() / 3) * 3 : first.getUTCMonth(), 1));
  while (cursor <= today) {
    const key = keyOf(cursor);
    const label = quarterly ? `Q${Math.floor(cursor.getUTCMonth() / 3) + 1} ${cursor.getUTCFullYear()}` : `${MONTHS[cursor.getUTCMonth()]} ${String(cursor.getUTCFullYear()).slice(2)}`;
    buckets.set(key, { key, label, won: 0, lost: 0, winRate: null });
    cursor.setUTCMonth(cursor.getUTCMonth() + (quarterly ? 3 : 1));
  }
  for (const d of closed) {
    const b = buckets.get(keyOf(d.closedAt!));
    if (!b) continue;
    if (d.outcome === "WON") b.won++;
    else b.lost++;
  }
  const list = Array.from(buckets.values());
  for (const b of list) b.winRate = b.won + b.lost ? b.won / (b.won + b.lost) : null;
  return list;
}

export type LostReasonRow = { key: PresalesLostReason | "NONE"; label: string; count: number; valueUsd: number };

/** Deals lost in the period by reason, most common first. */
export function lostReasons(deals: DashboardDeal[], start: Date | null): LostReasonRow[] {
  const rows = new Map<LostReasonRow["key"], LostReasonRow>();
  for (const d of deals) {
    if (d.outcome !== "LOST" || !inPeriod(d.closedAt, start)) continue;
    const key = d.lostReasonCategory ?? "NONE";
    const row = rows.get(key) ?? { key, label: key === "NONE" ? "Not recorded" : LOST_REASON_LABELS[key], count: 0, valueUsd: 0 };
    row.count++;
    row.valueUsd += d.valueUsd;
    rows.set(key, row);
  }
  return Array.from(rows.values()).sort((a, b) => (a.key === "NONE" ? 1 : b.key === "NONE" ? -1 : b.count - a.count || b.valueUsd - a.valueUsd));
}

const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export type Headline = {
  closedCount: number;
  wonCount: number;
  lostCount: number;
  winRate: number | null;
  /** Average value of the deals won in the period. */
  avgWonUsd: number | null;
  /** Average value of the open deals. */
  avgOpenUsd: number | null;
  /** Days from creation to Won, deals won in the period. */
  cycleDaysAvg: number | null;
  cycleDaysMedian: number | null;
  lostCycleDaysAvg: number | null;
  /** Closed deals with no close date (closed before it was recorded and not found in the audit log). */
  closedWithoutDate: number;
};

export function headline(deals: DashboardDeal[], start: Date | null): Headline {
  const won = deals.filter((d) => d.outcome === "WON" && inPeriod(d.closedAt, start));
  const lost = deals.filter((d) => d.outcome === "LOST" && inPeriod(d.closedAt, start));
  const open = deals.filter((d) => d.outcome === "OPEN");
  const days = (d: DashboardDeal) => Math.max(0, (d.closedAt!.getTime() - d.createdAt.getTime()) / DAY_MS);
  const wonDays = won.map(days);
  return {
    closedCount: won.length + lost.length,
    wonCount: won.length,
    lostCount: lost.length,
    winRate: won.length + lost.length ? won.length / (won.length + lost.length) : null,
    avgWonUsd: average(won.map((d) => d.valueUsd)),
    avgOpenUsd: average(open.map((d) => d.valueUsd)),
    cycleDaysAvg: average(wonDays),
    cycleDaysMedian: median(wonDays),
    lostCycleDaysAvg: average(lost.map(days)),
    closedWithoutDate: deals.filter((d) => d.outcome !== "OPEN" && !d.closedAt).length,
  };
}

export type StageTime = { stage: PresalesStage; label: string; avgDays: number | null; medianDays: number | null; stays: number };

/** Average days in each stage, over stays that finished in the period. */
export function timeInStage(deals: DashboardDeal[], start: Date | null, stageLabel: (s: PresalesStage) => string): StageTime[] {
  const byStage = new Map<PresalesStage, number[]>(STAGE_ORDER.map((s) => [s, []]));
  for (const d of deals) for (const s of completedStays(d)) if (inPeriod(s.endedAt, start)) byStage.get(s.stage)!.push(s.days);
  return STAGE_ORDER.map((s) => {
    const xs = byStage.get(s)!;
    return { stage: s, label: stageLabel(s), avgDays: average(xs), medianDays: median(xs), stays: xs.length };
  });
}

// --- Forecast by close month ---------------------------------------------------

export const FORECAST_KEYS = ["COMMIT", "BEST_CASE", "PIPELINE", "NONE"] as const;
export type ForecastKey = (typeof FORECAST_KEYS)[number];
export const FORECAST_MONTHS = 6;

export type ForecastBucket = { key: string; label: string; count: number; weightedUsd: number } & Record<ForecastKey, number>;

/**
 * Open deals' value by expected close month, split by the owner's forecast
 * (Likely to Win / Possible / Long shot / not set): past months together,
 * then this month and the next five, then later, then no date.
 */
export function forecastByMonth(deals: DashboardDeal[], today: Date): ForecastBucket[] {
  const empty = (key: string, label: string): ForecastBucket => ({ key, label, count: 0, weightedUsd: 0, COMMIT: 0, BEST_CASE: 0, PIPELINE: 0, NONE: 0 });
  const thisMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const months = Array.from({ length: FORECAST_MONTHS }, (_, i) => new Date(Date.UTC(thisMonth.getUTCFullYear(), thisMonth.getUTCMonth() + i, 1)));
  const past = empty("past", "Past due");
  const monthBuckets = months.map((m) => empty(`${m.getUTCFullYear()}-${m.getUTCMonth()}`, `${MONTHS[m.getUTCMonth()]} ${String(m.getUTCFullYear()).slice(2)}`));
  const later = empty("later", "Later");
  const none = empty("none", "No date");
  for (const d of deals) {
    if (d.outcome !== "OPEN") continue;
    let b: ForecastBucket;
    if (!d.expectedCloseDate) b = none;
    else if (d.expectedCloseDate < thisMonth) b = past;
    else {
      const i = (d.expectedCloseDate.getUTCFullYear() - thisMonth.getUTCFullYear()) * 12 + d.expectedCloseDate.getUTCMonth() - thisMonth.getUTCMonth();
      b = i < FORECAST_MONTHS ? monthBuckets[i] : later;
    }
    b.count++;
    b[d.forecastCategory ?? "NONE"] += d.valueUsd;
    b.weightedUsd += d.valueUsd * STAGE_WIN_PROBABILITY[d.stage];
  }
  return [past, ...monthBuckets, later, none].filter((b) => b.count > 0 || monthBuckets.includes(b));
}

// --- Deal ageing --------------------------------------------------------------

/** An open deal in the same stage longer than this (and not on hold) is stuck. */
export const STUCK_DAYS = 30;

export type AgeingRow = { id: string; name: string; client: string | null; stage: PresalesStage; valueUsd: number; daysInStage: number; onHold: boolean; stuck: boolean; ownerName: string | null };

/** Open deals, longest in their current stage first. */
export function dealAgeing(deals: DashboardDeal[], today: Date): AgeingRow[] {
  return deals
    .filter((d) => d.outcome === "OPEN")
    .map((d) => {
      const daysInStage = Math.max(0, Math.floor((today.getTime() - enteredCurrentStage(d).getTime()) / DAY_MS));
      return { id: d.id, name: d.name, client: d.client, stage: d.stage, valueUsd: d.valueUsd, daysInStage, onHold: d.onHold, stuck: !d.onHold && daysInStage > STUCK_DAYS, ownerName: d.ownerName };
    })
    .sort((a, b) => b.daysInStage - a.daysInStage || b.valueUsd - a.valueUsd);
}
