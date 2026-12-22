import "server-only";
import { prisma } from "@/lib/prisma";
import { PORTFOLIO_PROJECT_INCLUDE, buildPortfolioRow } from "@/lib/portfolio-data";
import { localParts, DEFAULT_TIME_ZONE } from "@/lib/jobs/clock";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { closingWithin, dealValueUsd, summarizePipeline } from "@/lib/presales-pipeline";
import { dealAgeing } from "@/lib/presales-dashboard";
import { failedRequired, type ReviewCheck } from "@/lib/code-review-core";
import { buildSummaryReport, summaryPeriod, type SummaryInput, type SummaryPeriod, type SummaryReport } from "@/lib/portfolio-summary-core";

/** Who sees the Portfolio, and so its Summary (same as app/portfolio/page.tsx). */
export const SUMMARY_ROLES = ["ADMIN", "TPM", "PROGRAM_MANAGER"] as const;

/** Today in the app's time zone, yyyy-mm-dd. */
export const appToday = () => localParts(new Date(), process.env.APP_TIME_ZONE || DEFAULT_TIME_ZONE).date;

const utc = (s: string) => new Date(`${s}T00:00:00Z`);

/**
 * Everything the Summary needs for a period and the one before it, as plain
 * lists for lib/portfolio-summary-core.ts. Deleted projects are left out;
 * archived ones count for what happened in the period but not for "now".
 * `withPresales` is the viewer's presales access (canViewPresales).
 */
export async function loadSummary(query: { period?: string; from?: string; to?: string }, withPresales: boolean): Promise<{ period: SummaryPeriod; report: SummaryReport; todayYmd: string }> {
  const todayYmd = appToday();
  const period = summaryPeriod(query, todayYmd);
  const from = utc(period.prev.from);
  const to = utc(period.range.to);
  const today = utc(todayYmd);
  const live = { project: { deletedAt: null } };

  const [projects, snapshots, releases, risks, actions, reviews, presales] = await Promise.all([
    prisma.project.findMany({ where: { deletedAt: null }, include: PORTFOLIO_PROJECT_INCLUDE, relationLoadStrategy: "join" }),
    prisma.healthSnapshot.findMany({ where: { ...live, weekOf: { gte: from, lt: to } }, select: { projectId: true, weekOf: true, rag: true, reasons: true, governancePct: true } }),
    prisma.release.findMany({ where: { ...live, releaseDate: { gte: from, lt: to } }, select: { projectId: true, releaseDate: true, type: true, deploymentStatus: true } }),
    prisma.riskItem.findMany({
      where: { ...live, OR: [{ dateRaised: { gte: from, lt: to } }, { escalatedAt: { gte: from, lt: to } }] },
      select: { projectId: true, type: true, status: true, probability: true, impact: true, dateRaised: true, escalatedAt: true },
    }),
    prisma.actionItem.findMany({
      where: { ...live, OR: [{ escalatedAt: { gte: from, lt: to } }, { status: { not: "Done" }, dueDate: { lt: today } }] },
      select: { projectId: true, status: true, dueDate: true, escalatedAt: true },
    }),
    prisma.codeReview.findMany({ where: { ...live, createdAt: { gte: from, lt: to } }, select: { projectId: true, prKey: true, createdAt: true, checks: true } }),
    withPresales ? loadPresales() : Promise.resolve(null),
  ]);

  const now = new Date();
  const input: SummaryInput = {
    period,
    todayYmd,
    projects: projects.map((p) => {
      const { row } = buildPortfolioRow(p, now);
      return {
        id: p.id,
        name: p.name,
        active: p.status === "ACTIVE",
        startDate: p.startDate,
        endDate: p.endDate,
        contractValue: p.contractValue,
        rag: row.rag,
        reasons: row.healthReasons,
        governancePct: row.progress,
        milestones: p.milestones,
      };
    }),
    snapshots: snapshots.map((s) => ({ ...s, weekOf: s.weekOf.toISOString().slice(0, 10) })),
    releases,
    risks,
    actions: actions.flatMap((a) => (a.projectId ? [{ ...a, projectId: a.projectId }] : [])),
    reviews: reviews.map((r) => ({ projectId: r.projectId, prKey: r.prKey, createdAt: r.createdAt, failedRequired: failedRequired(r.checks as unknown as ReviewCheck[]).length })),
    presales,
  };
  return { period, report: buildSummaryReport(input), todayYmd };
}

async function loadPresales(): Promise<SummaryInput["presales"]> {
  const [rows, rate] = await Promise.all([
    prisma.presalesProject.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        client: true,
        stage: true,
        outcome: true,
        onHold: true,
        estimatedValue: true,
        estimatedValueCurrency: true,
        expectedCloseDate: true,
        createdAt: true,
        updatedAt: true,
        closedAt: true,
        lostReasonCategory: true,
        source: true,
        leadType: true,
        practiceArea: true,
        industry: true,
        forecastCategory: true,
        deletedAt: true,
        dealOwnerPerson: { select: { name: true } },
        stateChanges: {
          orderBy: [{ at: "asc" }, { id: "asc" }],
          select: { at: true, fromStage: true, toStage: true, fromOutcome: true, toOutcome: true, fromOnHold: true, toOnHold: true },
        },
        _count: { select: { actionItems: { where: { status: { not: "Done" } } } } },
      },
    }),
    getUsdToBdtRate(),
  ]);
  const today = new Date();
  const pipelineDeals = rows.map((r) => ({ ...r, openActionCount: r._count.actionItems }));
  const pipeline = summarizePipeline(pipelineDeals, rate, today);
  const closing = closingWithin(pipelineDeals, rate, today);
  const deals = rows.map((r) => ({ ...r, valueUsd: dealValueUsd(r, rate), ownerName: r.dealOwnerPerson?.name ?? null, changes: r.stateChanges }));
  return {
    deals,
    openCount: pipeline.openCount,
    openValueUsd: pipeline.openValueUsd,
    weightedValueUsd: pipeline.weightedValueUsd,
    expectedWins: { count: closing.count, weightedUsd: closing.weightedUsd },
    stuck: dealAgeing(deals, today).filter((a) => a.stuck).length,
  };
}
