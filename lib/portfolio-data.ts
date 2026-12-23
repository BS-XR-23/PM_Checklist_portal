import type { HealthTrend } from "@/lib/health-trend-core";
import { unfilledRoles } from "@/lib/staffing-core";
import type { Prisma } from "@prisma/client";
import { PM_STAGES } from "@/lib/seed-data";
import { toSprintsForTotals, currentStage, isTrackedChecklistItem, COMPLETED_STAGE_LABEL } from "@/lib/calculations";
import { summarizeMilestones, milestoneDueDate, isMilestoneDone } from "@/lib/milestones";
import { computeProjectHealth, deliveryIndices, deliveryPct, governancePct } from "@/lib/project-health";
import type { Rag } from "@/lib/rag";
import { buildBillingForecast, type BillingForecast } from "@/lib/billing-forecast";
import { isDependencyOverdue } from "@/lib/dependencies";
import { isChecklistItemOverdue } from "@/lib/checklist";

// The exact `include` this module needs from `prisma.project.findMany` — kept
// next to the code that consumes it so the two can never drift apart.
export const PORTFOLIO_PROJECT_INCLUDE = {
  sprints: {
    orderBy: { startDate: "asc" as const },
    include: { tasks: { include: { person: true } } },
  },
  risks: true,
  checklistItems: true,
  milestones: { include: { payment: true, ownerPerson: { select: { name: true } } } },
  memberships: { where: { accessRole: "PM" as const }, include: { user: { select: { name: true } } }, take: 1 },
  dependencies: { where: { status: { not: "Done" } }, select: { status: true, priority: true, expectedDate: true } },
  wbsTasks: { select: { storyPoints: true, pctComplete: true } },
  // The staffing plan, for its unfilled roles (lib/staffing-core.ts).
  engagements: { select: { personId: true, endDate: true, createdAt: true, role: { select: { key: true, name: true, order: true } } } },
} satisfies Prisma.ProjectInclude;

export type ProjectWithPortfolioData = Prisma.ProjectGetPayload<{ include: typeof PORTFOLIO_PROJECT_INCLUDE }>;

export type AttentionSeverity = "Critical" | "High" | "Medium" | "Low";
export type AttentionIssue = { severity: AttentionSeverity; label: string };

export const SEVERITY_RANK: Record<AttentionSeverity, number> = { Critical: 4, High: 3, Medium: 2, Low: 1 };

// "Not Invoiced": nothing billed yet. "Outstanding": something's been billed
// and is still awaiting payment. "Fully Paid": everything ever billed has
// been collected. True partial-payment tracking would need milestone-level
// detail this rollup deliberately doesn't carry — "Outstanding" already
// covers "some of it is unpaid," which is the actionable distinction here.
export type FinancialStatus = "NOT_INVOICED" | "OUTSTANDING" | "PAID";

export type PortfolioRow = {
  id: string;
  name: string;
  client: string | null;
  /** The client record, for linking to its client page; null when no client is named. */
  clientId: string | null;
  status: "ACTIVE" | "ARCHIVED";
  pmName: string | null;
  stage: string;
  progress: number; // Governance % (checklist) — see lib/project-health.ts
  deliveryPct: number | null; // story points done / total WBS points
  contractValue: number;
  rag: Rag;
  healthReasons: string[];
  latestSpi: number | null;
  effortIndex: number | null;
  openHighRisks: number;
  openRisks: number;
  blockedDependencies: number;
  paidAmount: number;
  invoicedAmount: number; // billed, awaiting payment
  nextPaymentAmount: number; // earliest-due milestone tranche not yet invoiced
  financialStatus: FinancialStatus;
  nextMilestone: { name: string; date: Date; owner: string | null } | null;
  /** Roles on the staffing plan nobody fills now, in role-list order. */
  unfilledRoles: string[];
  updatedAt: Date;
  hasMissingData: boolean;
  issues: AttentionIssue[]; // sorted most-severe first
  /** Health against last week's snapshot (roadmap P2.6); added by the Portfolio page. */
  trend?: HealthTrend | null;
  /** The money above was taken out (withoutMoney): the viewer doesn't see this project's money. */
  moneyHidden?: boolean;
};

/**
 * A row with its money taken out, for a viewer who doesn't see this project's
 * money (docs/USER_ACCESS_PLAN.md §4: the Sees money tick, or PM on the
 * project). Done on the server, so the figures never reach the browser.
 */
export function withoutMoney<R extends PortfolioRow>(row: R): R {
  return { ...row, contractValue: 0, paidAmount: 0, invoicedAmount: 0, nextPaymentAmount: 0, financialStatus: "NOT_INVOICED", moneyHidden: true };
}

export type MilestoneEvent = {
  projectId: string;
  projectName: string;
  name: string;
  date: Date;
  owner: string | null;
};

function buildAttentionIssues(input: {
  openHighRisks: number;
  latestSpi: number | null;
  nextMilestone: { name: string; date: Date } | null;
  blockedDependencies: number;
  overdueDependencies: number;
  hasMissingData: boolean;
  overdueChecklistCount: number;
  unfilledRoles?: string[];
}): AttentionIssue[] {
  const issues: AttentionIssue[] = [];
  const today = new Date();

  if (input.openHighRisks > 0) {
    issues.push({ severity: "High", label: `${input.openHighRisks} High Risk${input.openHighRisks > 1 ? "s/Issues" : "/Issue"}` });
  }
  if (input.nextMilestone && input.nextMilestone.date < today) {
    issues.push({ severity: "High", label: `"${input.nextMilestone.name}" overdue` });
  }
  if (input.latestSpi != null) {
    if (input.latestSpi < 0.9) issues.push({ severity: "High", label: `SPI ${input.latestSpi.toFixed(2)}` });
    else if (input.latestSpi < 1) issues.push({ severity: "Medium", label: `SPI ${input.latestSpi.toFixed(2)}` });
  } else if (input.overdueChecklistCount > 0) {
    // No sprint/EVM data to judge schedule from — fall back to the checklist's
    // own overdue count as the next-best schedule signal.
    issues.push({ severity: "Medium", label: `${input.overdueChecklistCount} overdue checklist item${input.overdueChecklistCount > 1 ? "s" : ""}` });
  }
  if (input.blockedDependencies > 0) {
    issues.push({ severity: "Medium", label: `${input.blockedDependencies} blocked dependenc${input.blockedDependencies > 1 ? "ies" : "y"}` });
  }
  if (input.overdueDependencies > 0) {
    issues.push({ severity: "Medium", label: `${input.overdueDependencies} overdue dependenc${input.overdueDependencies > 1 ? "ies" : "y"}` });
  }
  if (input.unfilledRoles?.length) {
    const n = input.unfilledRoles.length;
    issues.push({ severity: "Medium", label: n <= 2 ? `${input.unfilledRoles.join(", ")} not filled` : `${n} roles not filled` });
  }
  if (input.hasMissingData) {
    issues.push({ severity: "Low", label: "Missing PM or contract value" });
  }

  return issues.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
}

/**
 * One project's Portfolio figures. Also the source of the weekly health
 * snapshot (lib/health-snapshot.ts), so the two can never disagree.
 */
export function buildPortfolioRow(
  p: ProjectWithPortfolioData,
  today: Date
): {
  row: PortfolioRow;
  milestoneEvents: MilestoneEvent[];
  incompleteCount: number;
  overdueCount: number;
  overdueMilestones: number;
  overdueDependencies: number;
} {
  // Same health definition as Dashboard/Delivery (lib/project-health.ts),
  // fed the project's client-facing milestones (never checklist gates).
  const health = computeProjectHealth({
    sprints: toSprintsForTotals(p.sprints),
    risks: p.risks,
    milestones: p.milestones,
    dependencies: p.dependencies,
    today,
  });
  const { rag, spi: latestSpi, effortIndex, openHighRisks } = health;

  const pmItems = p.checklistItems.filter((i) => i.type === "PM");
  // Same "first stage with incomplete work" definition as the single-project
  // Dashboard (lib/dashboard-data.ts) — null (every stage done) reads as
  // "Completed" here, since the Portfolio table needs a stage *label*.
  const stage = currentStage(pmItems, PM_STAGES) ?? COMPLETED_STAGE_LABEL;
  const progress = governancePct(p.checklistItems);

  const openRisks = p.risks.filter((r) => r.type === "Risk" && r.status !== "Closed" && r.status !== "Mitigated").length;

  const milestoneSummary = summarizeMilestones(
    p.milestones.map((m) => ({ ...m, ownerName: m.ownerPerson?.name ?? null })),
    p.contractValue,
    today
  );
  const { paidAmount, invoicedAmount } = milestoneSummary;
  const nextPaymentAmount = milestoneSummary.nextPayment?.amount ?? 0;

  const financialStatus: FinancialStatus = invoicedAmount > 0 ? "OUTSTANDING" : paidAmount > 0 ? "PAID" : "NOT_INVOICED";

  // Every not-done dated milestone, soonest first — overdue ones included,
  // so the Portfolio panel can badge them as overdue rather than hide them.
  const milestoneEvents: MilestoneEvent[] = p.milestones
    .filter((m) => !isMilestoneDone(m) && milestoneDueDate(m))
    .map((m) => ({
      projectId: p.id,
      projectName: p.name,
      name: m.name,
      date: milestoneDueDate(m) as Date,
      owner: m.ownerPerson?.name ?? null,
    }))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const incomplete = p.checklistItems.filter((i) => isTrackedChecklistItem(i) && i.status !== "COMPLETED");
  const overdue = incomplete.filter((i) => isChecklistItemOverdue(i, today));

  const hasMissingData = p.memberships.length === 0 || p.contractValue <= 0;
  // An overdue milestone outranks the next upcoming one here — this field
  // drives the "<name> overdue" attention issue and the table's Next column.
  const nextMilestone = milestoneSummary.overdue[0] ?? milestoneSummary.nextMilestone;

  const blockedDependencies = p.dependencies.filter((d) => d.status === "Blocked").length;
  const overdueDependencies = p.dependencies.filter((d) => isDependencyOverdue(d, today)).length;

  const roleOf = new Map(p.engagements.flatMap((e) => (e.role ? [[e.role.key, e.role] as const] : [])));
  const unfilled = unfilledRoles(p.engagements.map((e) => ({ personId: e.personId, endDate: e.endDate, createdAt: e.createdAt, roleKey: e.role?.key ?? null })), today)
    .map((key) => roleOf.get(key)!)
    .sort((a, b) => a.order - b.order)
    .map((r) => r.name);

  const issues = buildAttentionIssues({
    unfilledRoles: unfilled,
    openHighRisks,
    latestSpi,
    nextMilestone,
    blockedDependencies,
    overdueDependencies,
    hasMissingData,
    overdueChecklistCount: overdue.length,
  });

  const row: PortfolioRow = {
    id: p.id,
    name: p.name,
    client: p.client,
    clientId: p.clientId,
    status: p.status,
    pmName: p.memberships[0]?.user.name ?? null,
    stage,
    progress,
    deliveryPct: deliveryPct(p.wbsTasks),
    contractValue: p.contractValue,
    rag,
    healthReasons: health.reasons,
    unfilledRoles: unfilled,
    latestSpi,
    effortIndex,
    openHighRisks,
    openRisks,
    blockedDependencies,
    paidAmount,
    invoicedAmount,
    nextPaymentAmount,
    financialStatus,
    nextMilestone,
    updatedAt: p.updatedAt,
    hasMissingData,
    issues,
  };

  return {
    row,
    milestoneEvents,
    incompleteCount: incomplete.length,
    overdueCount: overdue.length,
    overdueMilestones: health.overdueMilestones,
    overdueDependencies,
  };
}

// `cpi` carries the portfolio-average Effort Index (SpiCpiChart's second
// series, labelled accordingly on the Portfolio page) — not dollar CPI.
export type TrendPoint = { weekEnding: string; spi: number | null; cpi: number | null };

/**
 * Health counts AND money are over ACTIVE projects only — an archived
 * project has no live health, and its contract isn't "in flight". (Money
 * used to include archived projects while health didn't, unlabelled.)
 */
export type PortfolioSummary = {
  totalProjects: number;
  activeProjects: number;
  healthy: number;
  atRisk: number;
  critical: number;
  noData: number; // active projects with nothing to rate health on yet (rag NONE)
  completed: number;
  totalContractValue: number;
  collected: number;
  outstanding: number;
  invoicedTotal: number; // collected + outstanding — everything ever billed
  /** Mean SPI (closed sprints) across active projects that have one. */
  avgSpi: number | null;
  spiProjects: number;
  billing: BillingForecast;
};

const NO_BUCKET = { amount: 0, items: [] };

/** The summary with its money taken out, for a viewer without Sees money. Counts and health stay. */
export function summaryWithoutMoney(s: PortfolioSummary): PortfolioSummary {
  return {
    ...s,
    totalContractValue: 0,
    collected: 0,
    outstanding: 0,
    invoicedTotal: 0,
    billing: { ready: NO_BUCKET, overdue: NO_BUCKET, months: [], later: NO_BUCKET, undated: NO_BUCKET, unallocated: { amount: 0, projects: [] }, dueSoonAmount: 0, dueSoonCount: 0 },
  };
}

export type PortfolioData = {
  rows: PortfolioRow[];
  summary: PortfolioSummary;
  upcomingMilestones: MilestoneEvent[];
  trendPoints: TrendPoint[];
};

export function buildPortfolioData(projects: ProjectWithPortfolioData[]): PortfolioData {
  const today = new Date();
  const built = projects.map((p) => buildPortfolioRow(p, today));

  const rows = built.map((b) => b.row);
  const active = built.filter((b) => b.row.status === "ACTIVE");

  const healthy = active.filter((b) => b.row.rag === "GREEN").length;
  const atRisk = active.filter((b) => b.row.rag === "AMBER").length;
  const critical = active.filter((b) => b.row.rag === "RED").length;
  const noData = active.filter((b) => b.row.rag === "NONE").length;
  const completed = rows.filter((r) => r.stage === COMPLETED_STAGE_LABEL).length;

  const activeRows = active.map((b) => b.row);
  const totalContractValue = activeRows.reduce((sum, r) => sum + r.contractValue, 0);
  const collected = activeRows.reduce((sum, r) => sum + r.paidAmount, 0);
  const outstanding = activeRows.reduce((sum, r) => sum + r.invoicedAmount, 0);

  const spiRows = activeRows.filter((r) => r.latestSpi != null);
  const avgSpi = spiRows.length ? spiRows.reduce((sum, r) => sum + (r.latestSpi as number), 0) / spiRows.length : null;

  const billing = buildBillingForecast(
    projects.filter((p) => p.status === "ACTIVE" && p.deletedAt === null),
    today
  );

  // Archived projects are closed out — their leftover milestones aren't
  // "upcoming" and shouldn't read as overdue work needing attention.
  const upcomingMilestones = active.flatMap((b) => b.milestoneEvents).sort((a, b) => a.date.getTime() - b.date.getTime());

  // Portfolio-wide average SPI / Effort Index by sprint end date — each
  // project's cumulative series from lib/project-health.ts#deliveryIndices,
  // grouped by date. Not a stored snapshot, so a date where only one project
  // has data still shows — it's just that date's average of whichever
  // projects reported one.
  const weekMap = new Map<string, { spi: number[]; cpi: number[] }>();
  const bucketFor = (d: Date) => {
    const key = d.toISOString().slice(0, 10);
    const bucket = weekMap.get(key) ?? { spi: [], cpi: [] };
    weekMap.set(key, bucket);
    return bucket;
  };
  for (const p of projects.filter((p) => p.status === "ACTIVE")) {
    const { spiHistory, effortHistory } = deliveryIndices(toSprintsForTotals(p.sprints));
    for (const h of spiHistory) bucketFor(h.endDate).spi.push(h.spi);
    for (const h of effortHistory) bucketFor(h.endDate).cpi.push(h.effortIndex);
  }
  const trendPoints: TrendPoint[] = Array.from(weekMap.entries())
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([weekEnding, { spi, cpi }]) => ({
      weekEnding,
      spi: spi.length ? spi.reduce((s, v) => s + v, 0) / spi.length : null,
      cpi: cpi.length ? cpi.reduce((s, v) => s + v, 0) / cpi.length : null,
    }));

  return {
    rows,
    summary: {
      totalProjects: rows.length,
      activeProjects: active.length,
      healthy,
      atRisk,
      critical,
      noData,
      completed,
      totalContractValue,
      collected,
      outstanding,
      invoicedTotal: collected + outstanding,
      avgSpi,
      spiProjects: spiRows.length,
      billing,
    },
    upcomingMilestones,
    trendPoints,
  };
}
