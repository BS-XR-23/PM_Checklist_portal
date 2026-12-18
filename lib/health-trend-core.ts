import type { Rag } from "@/lib/rag";
import { RAG_LABELS } from "@/lib/rag";

// Health trends and early warnings (roadmap P2.6). Pure: no database.
// The weekly HealthSnapshot rows (lib/health-snapshot.ts) are the history;
// lib/health-trend.ts loads them and lib/jobs/health-warnings.ts alerts.

/** Health at one point: live (Portfolio, Dashboard) or a weekly snapshot. */
export type HealthPoint = { rag: Rag; reasons: string[] };
export type SnapshotPoint = HealthPoint & { weekOf: string };

export type TrendDirection = "better" | "worse" | "same";

export type HealthTrend = {
  direction: TrendDirection;
  /** Last week's snapshot the live health is compared with. */
  was: SnapshotPoint;
  /** e.g. "Worse than last week: was Healthy (week of 6 Dec)". */
  text: string;
};

const RANK: Record<Exclude<Rag, "NONE">, number> = { GREEN: 0, AMBER: 1, RED: 2 };

/**
 * How health moved from `before` to `after`. A worse colour is worse; with the
 * same colour, more problems (the health reasons) is worse and fewer is better.
 * Null when either side has no data yet: there's nothing to compare.
 */
export function compareHealth(before: HealthPoint, after: HealthPoint): TrendDirection | null {
  if (before.rag === "NONE" || after.rag === "NONE") return null;
  const byColour = RANK[after.rag] - RANK[before.rag];
  if (byColour !== 0) return byColour > 0 ? "worse" : "better";
  const byIssues = after.reasons.length - before.reasons.length;
  return byIssues > 0 ? "worse" : byIssues < 0 ? "better" : "same";
}

/** The week before `weekOf` (both "YYYY-MM-DD", the Sunday that starts the week). */
export function previousWeekOf(weekOf: string): string {
  const d = new Date(`${weekOf}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString().slice(0, 10);
}

/** "6 Dec" for a week's Sunday. */
export function weekLabel(weekOf: string): string {
  return new Date(`${weekOf}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** "At Risk, 2 issues" / "Healthy". */
export function healthLabel(p: HealthPoint): string {
  const n = p.reasons.length;
  return n ? `${RAG_LABELS[p.rag]}, ${n} issue${n === 1 ? "" : "s"}` : RAG_LABELS[p.rag];
}

/**
 * Live health against last week's snapshot. Null without a snapshot for last
 * week, or when either has no data yet.
 */
export function healthTrend(now: HealthPoint, lastWeek: SnapshotPoint | null | undefined): HealthTrend | null {
  if (!lastWeek) return null;
  const direction = compareHealth(lastWeek, now);
  if (!direction) return null;
  const lead = direction === "worse" ? "Worse than last week" : direction === "better" ? "Better than last week" : "Same as last week";
  return { direction, was: lastWeek, text: `${lead}: was ${healthLabel(lastWeek)} (week of ${weekLabel(lastWeek.weekOf)})` };
}

/**
 * Health got worse two weeks running: the three latest snapshots are for
 * consecutive weeks, each worse than the one before, and the latest is from
 * this week or last week (an old run of snapshots isn't news).
 */
export function worsenedTwoWeeksRunning(snapshots: SnapshotPoint[], thisWeekOf: string): [SnapshotPoint, SnapshotPoint, SnapshotPoint] | null {
  const sorted = [...snapshots].sort((a, b) => a.weekOf.localeCompare(b.weekOf));
  if (sorted.length < 3) return null;
  const [a, b, c] = sorted.slice(-3);
  if (c.weekOf < previousWeekOf(thisWeekOf)) return null;
  if (previousWeekOf(c.weekOf) !== b.weekOf || previousWeekOf(b.weekOf) !== a.weekOf) return null;
  return compareHealth(a, b) === "worse" && compareHealth(b, c) === "worse" ? [a, b, c] : null;
}

export const SPI_FALLS_TO_WARN = 3;
/** A streak whose last sprint ended longer ago than this isn't news. */
export const SPI_STREAK_MAX_AGE_DAYS = 30;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * SPI fell three sprints in a row: the cumulative SPI shown after each of the
 * last three closed sprints is lower than after the sprint before (compared
 * at two decimals, as shown). Returns the run of values, oldest first, and
 * how many sprints in a row it fell (three or more).
 */
export function spiFallingStreak(
  spiHistory: { endDate: Date; spi: number }[],
  today: Date
): { falls: number; values: number[]; endDate: Date } | null {
  if (spiHistory.length < SPI_FALLS_TO_WARN + 1) return null;
  const last = spiHistory[spiHistory.length - 1];
  if (today.getTime() - last.endDate.getTime() > SPI_STREAK_MAX_AGE_DAYS * 86_400_000) return null;
  let falls = 0;
  for (let i = spiHistory.length - 1; i > 0 && round2(spiHistory[i].spi) < round2(spiHistory[i - 1].spi); i--) falls++;
  if (falls < SPI_FALLS_TO_WARN) return null;
  return { falls, values: spiHistory.slice(-(falls + 1)).map((h) => round2(h.spi)), endDate: last.endDate };
}

/** Alert text for a falling SPI. */
export function spiFallingAlert(projectName: string, streak: { falls: number; values: number[] }): { title: string; body: string } {
  const now = streak.values[streak.values.length - 1];
  return {
    title: `SPI falling: ${projectName}`,
    body: `SPI has fallen ${streak.falls} sprints in a row: ${streak.values.map((v) => v.toFixed(2)).join(" → ")}. Each of those sprints delivered less than planned${now < 1 ? ", and the project is now behind schedule" : ""}.`,
  };
}

/** Alert text for health getting worse two weeks running. */
export function healthWorseAlert(projectName: string, weeks: [SnapshotPoint, SnapshotPoint, SnapshotPoint]): { title: string; body: string } {
  const [, , c] = weeks;
  return {
    title: `Health worse two weeks running: ${projectName}`,
    body: `${weeks.map((w) => `${healthLabel(w)} (week of ${weekLabel(w.weekOf)})`).join(" → ")}.${c.reasons.length ? ` Now: ${c.reasons.join(" · ")}.` : ""}`,
  };
}
