import type { HealthRag } from "@prisma/client";
import { localParts, DEFAULT_TIME_ZONE } from "@/lib/jobs/clock";
import { buildPortfolioRow, type ProjectWithPortfolioData } from "@/lib/portfolio-data";
import { RAG_LABELS } from "@/lib/rag";

// Pure part of the weekly health snapshot (lib/health-snapshot.ts): which
// week a run belongs to, and the figures stored for a project. No database.

/**
 * The week a snapshot belongs to: the date of the Sunday that starts it, in
 * the team's time zone (the Bangladesh working week runs Sunday to Thursday).
 * Every run in the same week, scheduled or by hand, shares one row per project.
 */
export function snapshotWeekOf(now: Date, timeZone: string = DEFAULT_TIME_ZONE): string {
  const local = localParts(now, timeZone);
  const d = new Date(`${local.date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - local.weekday);
  return d.toISOString().slice(0, 10);
}

export type HealthSnapshotValues = {
  rag: HealthRag;
  reasons: string[];
  stage: string;
  spi: number | null;
  effortIndex: number | null;
  governancePct: number;
  deliveryPct: number | null;
  openHighRisks: number;
  overdueMilestones: number;
  overdueDependencies: number;
  overdueChecklistItems: number;
};

/** A project's figures, exactly as the Portfolio shows them today. */
export function snapshotValues(project: ProjectWithPortfolioData, today: Date): HealthSnapshotValues {
  const { row, overdueCount, overdueMilestones, overdueDependencies } = buildPortfolioRow(project, today);
  return {
    rag: row.rag,
    reasons: row.healthReasons,
    stage: row.stage,
    spi: row.latestSpi,
    effortIndex: row.effortIndex,
    governancePct: row.progress,
    deliveryPct: row.deliveryPct,
    openHighRisks: row.openHighRisks,
    overdueMilestones,
    overdueDependencies,
    overdueChecklistItems: overdueCount,
  };
}

/** The job's result line, e.g. "Saved health for 5 active projects, week of 2026-12-13: 2 Healthy, 1 At Risk, …". */
export function snapshotSummary(weekOf: string, rags: HealthRag[]): string {
  if (rags.length === 0) return `No active projects to snapshot (week of ${weekOf}).`;
  const order: HealthRag[] = ["GREEN", "AMBER", "RED", "NONE"];
  const counts = order.map((r) => `${rags.filter((x) => x === r).length} ${RAG_LABELS[r]}`).join(", ");
  return `Saved health for ${rags.length} active project${rags.length === 1 ? "" : "s"}, week of ${weekOf}: ${counts}.`;
}
