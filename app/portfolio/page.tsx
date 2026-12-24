import Link from "next/link";
import clsx from "clsx";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { formatMoney, formatPct, formatShortDate, formatDateTime, formatMonthShortLabel } from "@/lib/format";
import { RAG_LABELS } from "@/lib/rag";
import type { BillingBucket } from "@/lib/billing-forecast";
import { ATTENTION_SEVERITY_COLORS } from "@/lib/colors";
import { AppShell } from "@/components/layout/app-shell";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { TrendBar } from "@/components/ui/trend-bar";
import { SpiCpiChart } from "@/components/charts/spi-cpi-chart";
import { IconDownload, IconCheckCircle } from "@/components/layout/icons";
import { CardHeader, DashboardPage, GLASS_CARD, ICONS, LIGHT_BUTTON, PageHero, RAG_TONE, STRIPES, SegmentBar, TonePill } from "@/components/ui/dashboard";
import { PORTFOLIO_PROJECT_INCLUDE, buildPortfolioData, summaryWithoutMoney, withoutMoney, type PortfolioRow, type PortfolioSummary } from "@/lib/portfolio-data";
import { PortfolioClient } from "./portfolio-table";
import { RefreshButton } from "@/components/ui/refresh-button";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { canViewPresales, closingWithin, summarizePipeline } from "@/lib/presales-pipeline";
import { PipelineSection } from "./pipeline-section";
import { PortfolioTabs } from "./portfolio-tabs";
import { loadLastWeekSnapshots } from "@/lib/health-trend";
import { healthTrend } from "@/lib/health-trend-core";
import { HealthTrendArrow } from "@/components/ui/health-trend-arrow";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

export default async function PortfolioPage() {
  const user = await requireUser();

  // Coarse, cross-project view: Admin/TPM/Program Manager only. Detailed,
  // item-level data lives inside each project's own modules — this page
  // links a viewer *to* a project's Dashboard, but never inlines that
  // module-level detail here itself.
  if (!can(user, "portfolio.view")) {
    redirect("/projects");
  }

  const generatedAt = new Date();

  // Presales roles are checked on their own, so the pipeline section can't
  // outlive a change to who may see the Portfolio (roadmap P2.2).
  const showPipeline = canViewPresales(user);
  const [projects, pipeline] = await Promise.all([
    prisma.project.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      include: PORTFOLIO_PROJECT_INCLUDE,
      relationLoadStrategy: "join",
    }),
    showPipeline ? loadPipeline(generatedAt) : Promise.resolve(null),
  ]);

  // Without Sees money, the figures are taken out here so they never reach the browser.
  const showMoney = can(user, "money.seeAll");
  const built = buildPortfolioData(projects);
  const { upcomingMilestones, trendPoints } = built;
  const builtRows = showMoney ? built.rows : built.rows.map(withoutMoney);
  const summary = showMoney ? built.summary : summaryWithoutMoney(built.summary);
  // Live health against last week's snapshot, for active projects (roadmap P2.6).
  const lastWeek = await loadLastWeekSnapshots(
    builtRows.filter((r) => r.status === "ACTIVE").map((r) => r.id),
    generatedAt
  );
  const rows = builtRows.map((r) => (r.status === "ACTIVE" ? { ...r, trend: healthTrend({ rag: r.rag, reasons: r.healthReasons }, lastWeek.get(r.id)) } : r));

  const attentionRows = rows
    .filter((r) => r.status === "ACTIVE" && (r.rag === "RED" || r.rag === "AMBER"))
    .sort((a, b) => (a.rag === b.rag ? b.openHighRisks - a.openHighRisks : a.rag === "RED" ? -1 : 1));

  // Active projects only — same scope as every other figure on the page.
  const activeRows = rows.filter((r) => r.status === "ACTIVE");
  const stageBreakdown = Array.from(
    activeRows.reduce((map, r) => map.set(r.stage, (map.get(r.stage) ?? 0) + 1), new Map<string, number>())
  ).sort((a, b) => b[1] - a[1]);

  const middleContent = (
    <>
      {/* Needs Management Attention — first, because it's what this page is for */}
      {attentionRows.length > 0 ? (
        <section className="rounded-2xl border border-warn-200 bg-warn-50/85 p-5 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur">
          <CardHeader
            icon={ICONS.alert}
            tone="warn"
            title="Needs Management Attention"
            action={<span className="text-xs text-slate-500">{attentionRows.length} project{attentionRows.length > 1 ? "s" : ""} to review</span>}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {attentionRows.map((r) => (
              <AttentionCard key={r.id} row={r} />
            ))}
          </div>
        </section>
      ) : (
        <div className="flex items-center gap-2 rounded-2xl border border-good-200 bg-good-50/85 px-4 py-3 text-sm font-medium text-good-800 backdrop-blur">
          <IconCheckCircle className="h-4 w-4" />
          No active project is Critical or At Risk.
        </div>
      )}

      {showMoney && <BillingSection summary={summary} />}

      {pipeline && <PipelineSection summary={pipeline.summary} closing={pipeline.closing} showValues={can(user, "presales.money")} />}
    </>
  );

  const showTrend = trendPoints.length >= 2;

  return (
    <AppShell user={user}>
      <DashboardPage>
        <PageHero
          icon={ICONS.chart}
          title="Portfolio"
          subtitle={
            <>
              <p>
                {showMoney
                  ? "Active projects at a glance: what needs attention, what money is due, and how delivery is tracking."
                  : "Active projects at a glance: what needs attention and how delivery is tracking. Money is hidden: it needs Sees money."}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">Last updated: {formatDateTime(generatedAt)}</p>
            </>
          }
          actions={
            <>
              <RefreshButton className={LIGHT_BUTTON} />
              <a href="/api/portfolio/export" className={LIGHT_BUTTON}>
                <IconDownload className="h-4 w-4" />
                Export
              </a>
            </>
          }
        />
        <PortfolioTabs active="Overview" viewer={user} />

        <PortfolioClient rows={rows} summary={summary} middleContent={middleContent} showMoney={showMoney} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {/* Upcoming Milestones */}
          <section className={clsx(GLASS_CARD, "p-5")}>
            <CardHeader icon={ICONS.clock} tone="brand" title="Upcoming Milestones" />
            {upcomingMilestones.length === 0 ? (
              <p className="text-sm text-slate-400">No dated client milestones on active projects. Add dates on each project&apos;s Milestones &amp; Payments tab.</p>
            ) : (
              <ul className="space-y-1">
                {upcomingMilestones.slice(0, 7).map((m, i) => {
                  const daysRemaining = Math.ceil((m.date.getTime() - generatedAt.getTime()) / 86400000);
                  const tone = daysRemaining < 0 ? "risk" : daysRemaining <= 7 ? "warn" : "neutral";
                  const label = daysRemaining < 0 ? `${Math.abs(daysRemaining)}d overdue` : daysRemaining === 0 ? "Due today" : daysRemaining <= 7 ? `${daysRemaining}d left` : `in ${daysRemaining}d`;
                  return (
                    <li key={i}>
                      <Link href={`/projects/${m.projectId}/milestones`} prefetch={false} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-white">
                        <span className="w-14 shrink-0 text-xs font-semibold text-slate-500">{formatShortDate(m.date)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-slate-800 font-medium truncate">{m.name}</p>
                          <p className="text-xs text-slate-400 truncate">
                            {m.projectName} · {m.owner ?? "Unassigned"}
                          </p>
                        </div>
                        <TonePill tone={tone} dot={false} className="shrink-0">
                          {label}
                        </TonePill>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Delivery trend + stage mix — only what there's real data for */}
          <section className={clsx(GLASS_CARD, "p-5")}>
            <CardHeader icon={ICONS.layers} tone="brand" title="Delivery Trend & Stages" />
            <div className="space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1.5">Portfolio avg. SPI / Effort Index by closed sprint</p>
                {showTrend ? (
                  <SpiCpiChart data={trendPoints} secondLabel="Effort Index" />
                ) : (
                  <p className="text-sm text-slate-400">
                    {trendPoints.length === 1 ? "Only one closed sprint across active projects so far — the trend appears after the next one closes." : "No closed sprints on active projects yet."}
                  </p>
                )}
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1.5">Active projects by stage</p>
                {stageBreakdown.length === 0 ? (
                  <p className="text-sm text-slate-400">No active projects.</p>
                ) : (
                  <div className="space-y-1.5">
                    {stageBreakdown.map(([stage, count]) => (
                      <TrendBar key={stage} label={stage} value={count} max={activeRows.length} />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </DashboardPage>
    </AppShell>
  );
}

async function loadPipeline(today: Date) {
  const [rows, rate] = await Promise.all([
    prisma.presalesProject.findMany({
      where: { deletedAt: null, outcome: "OPEN" },
      select: {
        outcome: true,
        stage: true,
        estimatedValue: true,
        estimatedValueCurrency: true,
        expectedCloseDate: true,
        updatedAt: true,
        onHold: true,
        deletedAt: true,
        _count: { select: { actionItems: { where: { status: { not: "Done" } } } } },
      },
    }),
    getUsdToBdtRate(),
  ]);
  const deals = rows.map(({ _count, ...d }) => ({ ...d, openActionCount: _count.actionItems }));
  return { summary: summarizePipeline(deals, rate, today), closing: closingWithin(deals, rate, today) };
}

/**
 * Money for active projects in one place: where the contract stands
 * (collected / invoiced-unpaid / scheduled / not tied to a milestone), what
 * should be invoiced and when, and the data gaps that stop a forecast.
 */
function BillingSection({ summary }: { summary: PortfolioSummary }) {
  const b = summary.billing;
  const contract = summary.totalContractValue;
  const notInvoiced = Math.max(0, contract - summary.invoicedTotal - b.unallocated.amount);
  // The same money colors as Clients: collected green, invoiced amber, still to bill grey stripes.
  const segments = [
    { label: "Collected", amount: summary.collected, swatch: "bg-good-500" },
    { label: "Invoiced, awaiting payment", amount: summary.outstanding, swatch: "bg-warn-500" },
    { label: "Scheduled on milestones, not invoiced", amount: notInvoiced, swatch: STRIPES },
    { label: "Not tied to any milestone", amount: b.unallocated.amount, swatch: "bg-slate-300" },
  ];
  const rows: { key: string; label: string; bucket: BillingBucket; tone?: "green" | "red" }[] = [
    ...(b.ready.items.length ? [{ key: "ready", label: "Ready to invoice", bucket: b.ready, tone: "green" as const }] : []),
    ...(b.overdue.items.length ? [{ key: "overdue", label: "Past due date", bucket: b.overdue, tone: "red" as const }] : []),
    ...b.months.map((m) => ({ key: m.month, label: formatMonthShortLabel(new Date(`${m.month}-01T00:00:00Z`)), bucket: m })),
    ...(b.later.items.length ? [{ key: "later", label: "Later", bucket: b.later }] : []),
  ];
  const maxBucket = Math.max(1, ...rows.map((r) => r.bucket.amount));
  const anyScheduled = rows.some((r) => r.bucket.items.length > 0);

  return (
    <section id="billing" className={clsx(GLASS_CARD, "scroll-mt-4 p-5")}>
      <CardHeader
        icon={ICONS.money}
        tone="good"
        title={
          <span className="inline-flex items-center gap-1.5">
            Billing &amp; Cash
            <InfoTooltip text="Active projects only. Built from each project's Milestones & Payments: a tranche is contract value × payment %. Ready to invoice = the milestone is completed but not invoiced yet. Months use the milestone's forecast date if re-forecast, otherwise its planned date." />
          </span>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        <div className="lg:col-span-2 space-y-3">
          <div>
            <p className="text-xs font-medium text-slate-500">Contract value — active projects</p>
            <p className="text-3xl font-extrabold tracking-tight text-slate-900">{formatMoney(contract)}</p>
          </div>
          <SegmentBar rest={false} className="h-3.5 bg-slate-100" parts={segments.map((sg) => ({ share: contract > 0 ? sg.amount / contract : 0, className: sg.swatch }))} />
          <ul className="space-y-1 text-xs">
            {segments.map((sg) => (
              <li key={sg.label} className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <span className={clsx("h-3 w-3 rounded", sg.swatch)} aria-hidden />
                  {sg.label}
                </span>
                <span className="font-semibold text-slate-800">
                  {formatMoney(sg.amount)}
                  <span className="ml-1 font-normal text-slate-400">{contract > 0 ? formatPct(sg.amount / contract) : ""}</span>
                </span>
              </li>
            ))}
          </ul>

          {(b.unallocated.projects.length > 0 || b.undated.items.length > 0) && (
            <div className="space-y-1.5 rounded-xl border border-warn-200 bg-warn-50/80 p-3 text-xs text-warn-900">
              <p className="font-semibold">Can&apos;t be forecast yet</p>
              <ul className="space-y-1">
                {b.unallocated.projects.map((p) => (
                  <li key={p.projectId}>
                    <Link href={`/projects/${p.projectId}/milestones`} prefetch={false} className="font-medium hover:underline">
                      {p.projectName}
                    </Link>
                    : {formatPct(p.pct)} of the contract ({formatMoney(p.amount)}) isn&apos;t assigned to any milestone payment
                  </li>
                ))}
                {b.undated.items.map((i) => (
                  <li key={`${i.projectId}-${i.milestoneName}`}>
                    <Link href={`/projects/${i.projectId}/milestones`} prefetch={false} className="font-medium hover:underline">
                      {i.projectName}
                    </Link>
                    : &ldquo;{i.milestoneName}&rdquo; ({formatPct(i.paymentPct)}, {formatMoney(i.amount)}) has no date
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="lg:col-span-3">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">Billing forecast — not-yet-invoiced tranches by due month</p>
            {b.dueSoonCount > 0 && (
              <p className="text-xs text-slate-500">
                Next 90 days: <span className="font-semibold text-slate-800">{formatMoney(b.dueSoonAmount)}</span> ({b.dueSoonCount})
              </p>
            )}
          </div>
          {!anyScheduled ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-500">
              No dated, un-invoiced payment tranches on active projects. Set each milestone&apos;s payment % and date on Milestones &amp; Payments to see the forecast.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {rows.map((r) => (
                <li key={r.key}>
                  <details className="group">
                    <summary className={clsx("flex cursor-pointer list-none items-center gap-3 rounded-lg px-1.5 py-1 hover:bg-white", r.bucket.items.length === 0 && "pointer-events-none")}>
                      <span className={clsx("w-28 shrink-0 text-xs", r.tone === "red" ? "font-semibold text-risk-700" : r.tone === "green" ? "font-semibold text-good-700" : "text-slate-600")}>{r.label}</span>
                      <span className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <span
                          className={clsx("block h-full rounded-full", r.tone === "red" ? "bg-risk-500" : r.tone === "green" ? "bg-good-500" : "bg-brand-400")}
                          style={{ width: `${(r.bucket.amount / maxBucket) * 100}%` }}
                        />
                      </span>
                      <span className="w-28 shrink-0 text-right text-xs">
                        {r.bucket.items.length ? (
                          <>
                            <span className="font-semibold text-slate-800">{formatMoney(r.bucket.amount)}</span>
                            <span className="ml-1 text-slate-400">· {r.bucket.items.length}</span>
                          </>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </span>
                    </summary>
                    {r.bucket.items.length > 0 && (
                      <ul className="mb-1 ml-32 mt-1 space-y-0.5 text-xs text-slate-600">
                        {r.bucket.items.map((i) => (
                          <li key={`${i.projectId}-${i.milestoneName}`} className="flex justify-between gap-2">
                            <Link href={`/projects/${i.projectId}/milestones`} prefetch={false} className="truncate hover:underline">
                              {i.projectName} · {i.milestoneName} ({formatPct(i.paymentPct)})
                            </Link>
                            <span className="shrink-0 text-slate-500">
                              {formatMoney(i.amount)}
                              {i.due ? ` · ${formatShortDate(i.due)}` : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function AttentionCard({ row: r }: { row: PortfolioRow }) {
  const isCritical = r.rag === "RED";
  const issues = r.issues.length > 0 ? r.issues : [{ severity: "Low" as const, label: "Needs review" }];

  return (
    <div className={clsx("rounded-xl border border-l-4 bg-white/90 p-3.5 shadow-sm", isCritical ? "border-risk-200 border-l-risk-600" : "border-warn-200 border-l-warn-500")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-900">{r.name}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <TonePill tone={RAG_TONE[r.rag]}>{RAG_LABELS[r.rag]}</TonePill>
            <HealthTrendArrow trend={r.trend} label="short" />
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {issues.map((issue, i) => {
              const c = ATTENTION_SEVERITY_COLORS[issue.severity];
              return (
                <span
                  key={i}
                  className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                  style={{ backgroundColor: c.bg, color: c.text }}
                  title={issue.severity}
                >
                  {issue.label}
                </span>
              );
            })}
          </div>
        </div>
        <Link href={`/projects/${r.id}/dashboard`} prefetch={false} className="shrink-0 whitespace-nowrap text-xs font-semibold text-brand-600 hover:text-brand-700">
          View Project →
        </Link>
      </div>
    </div>
  );
}
