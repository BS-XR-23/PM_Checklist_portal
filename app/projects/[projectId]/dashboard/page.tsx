import Link from "next/link";
import clsx from "clsx";
import { getDashboardData } from "@/lib/dashboard-data";
import { formatPct, formatMoney, formatDate, formatShortDate } from "@/lib/format";
import { RISK_SEVERITY_COLORS, INDEX_BAND_COLORS, indexBand } from "@/lib/colors";
import { RAG_COLORS, RAG_LABELS } from "@/lib/rag";
import { requireModuleAccess, getModuleAccess, requireUser, seesContractMoney } from "@/lib/rbac";
import { canViewResourcing } from "@/lib/resourcing-rbac";
import { prisma } from "@/lib/prisma";
import { loadUnfilledRoleKeys } from "@/lib/staffing";
import { CardHeader, DashboardPage as DashboardCanvas, GLASS_CARD, ICONS, RAG_TONE, StatCard } from "@/components/ui/dashboard";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { IconCheckCircle } from "@/components/layout/icons";
import { SpiSparkline } from "@/components/charts/spi-sparkline";
import { DeliveryProgressGauge } from "@/components/charts/delivery-progress-gauge";
import { MoneyBar } from "@/components/ui/money-bar";
import { loadFirstWeek } from "@/lib/first-week";
import { FirstWeekBar } from "@/components/first-week/first-week-bar";
import { loadSuggestedLessons } from "@/lib/lessons";
import { SuggestedLessons } from "@/components/lessons/suggested-lessons";
import { DetailedReporting } from "./detailed-reporting";
import { loadHealthTrend } from "@/lib/health-trend";
import { HealthTrendArrow } from "@/components/ui/health-trend-arrow";

// Order is by question, most urgent first: Where are we? (status strip) ·
// What needs me? (attention) · How far along? (progress) · Money ·
// then reporting depth, collapsed.
export default async function DashboardPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const [access, decisionLogAccess, riskRegisterAccess, milestonesAccess, pmPlanAccess, dependenciesAccess] = await Promise.all([
    requireModuleAccess(params.projectId, "DASHBOARD", "READ_LIMITED"),
    getModuleAccess(params.projectId, "DECISION_LOG"),
    getModuleAccess(params.projectId, "RISK_REGISTER"),
    getModuleAccess(params.projectId, "MILESTONES"),
    getModuleAccess(params.projectId, "PM_PLAN"),
    getModuleAccess(params.projectId, "DEPENDENCIES"),
  ]);
  // READ_LIMITED (the Client default): overall progress only — no financial/
  // risk snapshot, no attention list, no health reasons.
  const financialsVisible = access !== "READ_LIMITED";

  const data = await getDashboardData(params.projectId);
  const { financial } = data;
  const base = `/projects/${data.project.id}`;

  const statusCount = (status: (typeof data.statusBreakdown)[number]["status"]) => data.statusBreakdown.find((s) => s.status === status)?.count ?? 0;
  const overdueCount = data.reminders.filter((r) => r.band === "OVERDUE").length;
  // Only warnings whose fix page this viewer can open.
  const warnings = financialsVisible
    ? data.warnings.filter((w) => {
        const fixAccess = w.route === "risks" ? riskRegisterAccess : w.route === "dependencies" ? dependenciesAccess : milestonesAccess;
        return fixAccess !== "NONE";
      })
    : [];
  const hasAttention = financialsVisible && (data.reminders.length > 0 || warnings.length > 0);
  const showDecisions = decisionLogAccess !== "NONE" && data.recentDecisions.length > 0;
  const sprint = data.currentSprint;
  // Against last week's snapshot (roadmap P2.6). Not for a READ_LIMITED Client: the comparison names the issue count.
  const trend = financialsVisible ? await loadHealthTrend(data.project.id, { rag: data.rag, reasons: data.healthReasons }) : null;

  // Roles on the staffing plan nobody fills — for the people who can see the plan.
  const user = await requireUser();
  const unfilledKeys = canViewResourcing(user) ? await loadUnfilledRoleKeys(params.projectId) : [];
  const unfilledNames = unfilledKeys.length
    ? (await prisma.projectRole.findMany({ where: { key: { in: unfilledKeys } }, orderBy: { order: "asc" }, select: { name: true } })).map((r) => r.name)
    : [];

  // A new project's first-week steps. While they show, their Team step names the unfilled roles.
  const [firstWeek, lessons] = await Promise.all([loadFirstWeek(params.projectId), loadSuggestedLessons(params.projectId)]);
  const firstWeekShown = !!firstWeek && !firstWeek.hidden && !firstWeek.week.done;

  return (
    <DashboardCanvas className="-m-4 min-h-[calc(100vh-8rem)] sm:-m-6" width="max-w-none">
      <FirstWeekBar projectId={data.project.id} firstWeek={firstWeek} />
      <SuggestedLessons suggested={lessons} open={firstWeekShown} />
      {unfilledNames.length > 0 && !firstWeekShown && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warn-200 bg-warn-50/90 px-4 py-2.5 text-sm text-warn-900 backdrop-blur">
          <span>
            <span className="font-semibold">Not filled on the staffing plan:</span> {unfilledNames.join(", ")}. Their checklist items go to the Project Manager.
          </span>
          <Link href={`${base}/resourcing`} className="text-xs font-medium text-warn-800 underline hover:text-warn-950">
            Open the staffing plan
          </Link>
        </div>
      )}
      {/* 1 · Where are we — every role with dashboard access */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={ICONS.shield} tone={RAG_TONE[data.rag]} label="Health" className={clsx("border-l-4", HEALTH_EDGE[data.rag])}>
          <Figure style={{ color: RAG_COLORS[data.rag].ink }}>{RAG_LABELS[data.rag]}</Figure>
          {/* Reasons can name risks/schedule figures — never for a READ_LIMITED Client. */}
          {data.rag === "NONE" ? (
            <Detail>Add a client milestone, start a sprint, or log risks to rate health</Detail>
          ) : financialsVisible ? (
            <Detail>
              {data.healthReasons.join(" · ") || "No issues found"}
              {trend && <HealthTrendArrow trend={trend} label="full" className="mt-1" />}
            </Detail>
          ) : null}
        </StatCard>
        <StatCard
          icon={ICONS.layers}
          tone="brand"
          label={
            <span className="inline-flex items-center gap-1">
              Stage
              <InfoTooltip text="The first PM checklist stage with unfinished work — same rule as the Projects list and Portfolio." />
            </span>
          }
        >
          <Figure>{data.stage.label}</Figure>
          <Detail>{data.stage.step > 0 ? `Stage ${data.stage.step} of ${data.stage.of} · PM checklist` : data.stage.of ? "Every PM stage done" : "No PM checklist items"}</Detail>
        </StatCard>
        <StatCard icon={ICONS.gauge} tone="brand" label={sprint?.state === "RUNNING" ? "Current sprint" : "Sprint"}>
          <Figure>{sprint ? sprint.name : "—"}</Figure>
          {!sprint ? (
            <Detail>No sprints yet</Detail>
          ) : sprint.state === "RUNNING" ? (
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-brand-500" style={{ width: `${sprint.plannedPoints ? (sprint.earnedPoints / sprint.plannedPoints) * 100 : 0}%` }} />
              </div>
              <Detail>
                {sprint.earnedPoints.toFixed(1)} of {sprint.plannedPoints.toFixed(1)} pts ·{" "}
                {sprint.daysLeft > 1 ? `${sprint.daysLeft} days left` : sprint.daysLeft === 1 ? "ends tomorrow" : sprint.daysLeft === 0 ? "ends today" : <span className="font-semibold text-risk-700">past end date — close it</span>}
              </Detail>
            </div>
          ) : (
            <Detail>{`Not started · planned ${formatShortDate(sprint.startDate)} – ${formatShortDate(sprint.endDate)}`}</Detail>
          )}
        </StatCard>
        <StatCard icon={ICONS.flag} tone={data.overdueMilestones.length ? "risk" : "neutral"} label="Next milestone">
          <Figure>{data.nextMilestone?.name ?? "—"}</Figure>
          <Detail>
            {data.nextMilestone ? formatDate(data.nextMilestone.date) : "Nothing upcoming"}
            {data.overdueMilestones.length > 0 && <span className="block font-semibold text-risk-700">{data.overdueMilestones.length} overdue</span>}
            <span className="block">{data.plannedEnd ? `Planned end ${formatDate(data.plannedEnd)}` : "No planned end — no dated milestones"}</span>
          </Detail>
        </StatCard>
      </div>

      {/* 2 · What needs me — PM/TPM/Admin safety net, never a Client */}
      {(hasAttention || showDecisions) && (
        <div className={hasAttention && showDecisions ? "grid grid-cols-1 lg:grid-cols-5 gap-4 items-start" : undefined}>
          {hasAttention && (
            <section className={clsx(GLASS_CARD, "min-w-0 p-5 lg:col-span-3")}>
              <CardHeader
                icon={ICONS.bell}
                tone={overdueCount > 0 ? "risk" : "warn"}
                title="Needs attention"
                action={
                  overdueCount > 0 && (
                    <span className="inline-flex items-center rounded-full bg-risk-50 px-2.5 py-0.5 text-xs font-semibold text-risk-700">{overdueCount} overdue</span>
                  )
                }
                className="mb-2"
              />
              {warnings.length > 0 && (
                <ul className="mb-2 space-y-1">
                  {warnings.map((w) => (
                    <li key={w.text}>
                      <Link
                        href={`${base}/${w.route}`}
                        prefetch={false}
                        className={clsx(
                          "flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:opacity-90",
                          w.tone === "red" ? "bg-risk-50 text-risk-800" : "bg-warn-50 text-warn-900"
                        )}
                      >
                        <span aria-hidden>⚠</span>
                        <span className="min-w-0 flex-1">{w.text}</span>
                        <span className="shrink-0 text-xs font-medium opacity-70">Fix →</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {data.reminders.length > 0 && (
                <div className="space-y-1">
                  {data.reminders.slice(0, 6).map((r) => {
                    const color = r.band === "OVERDUE" ? RISK_SEVERITY_COLORS.high : RISK_SEVERITY_COLORS.medium;
                    return (
                      <Link key={r.id} href={`${base}/${r.route}`} prefetch={false} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-white">
                        <div className="min-w-0">
                          <p className="text-sm text-slate-800 truncate">{r.itemText}</p>
                          <p className="text-xs text-slate-400">
                            {r.context} · {r.source === "ACTION_ITEM" ? "Due" : "Planned"} {formatDate(r.plannedDate)}
                          </p>
                        </div>
                        <span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium shrink-0" style={{ backgroundColor: color.bg, color: color.text }}>
                          {r.band === "OVERDUE" ? "Overdue" : "Due soon"}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
              {data.reminders.length > 6 && (
                <div className="mt-2 pt-2 border-t border-slate-100 text-right">
                  <Link href="/my-work?view=all" prefetch={false} className="text-xs font-medium text-brand-600 hover:text-brand-700">
                    +{data.reminders.length - 6} more on My Work →
                  </Link>
                </div>
              )}
            </section>
          )}

          {showDecisions && (
            <section className={clsx(GLASS_CARD, "min-w-0 p-5 lg:col-span-2")}>
              <CardHeader
                icon={ICONS.message}
                tone="neutral"
                title="Recent decisions"
                action={
                  <Link href={`${base}/decisions`} prefetch={false} className="text-xs font-medium text-brand-600 hover:text-brand-700">
                    View all →
                  </Link>
                }
                className="mb-2"
              />
              <div className="space-y-1">
                {data.recentDecisions.map((d) => (
                  <Link key={d.id} href={`${base}/decisions`} prefetch={false} className="block rounded-lg px-2 py-1.5 hover:bg-white">
                    <p className="text-sm text-slate-800 line-clamp-2">{d.decision}</p>
                    <p className="text-xs text-slate-400">
                      {d.decidedByName ?? "—"}
                      {d.date ? ` · ${formatDate(d.date)}` : ""}
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      {financialsVisible && !hasAttention && (
        <div className="flex items-center gap-2 rounded-2xl border border-good-200 bg-good-50/85 px-4 py-3 text-sm font-medium text-good-800 backdrop-blur">
          <IconCheckCircle className="h-4 w-4" />
          Nothing overdue or due soon, and no data problems found.
        </div>
      )}

      {/* 3 · How far along — Governance (checklists) and Delivery (story points) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className={clsx(GLASS_CARD, "p-5")}>
          <CardHeader
            icon={ICONS.check}
            tone="good"
            title={
              <span className="inline-flex items-center gap-1">
                Governance
                <InfoTooltip text="Checklist items completed across every checklist. Not Applicable and recurring cadence items don't count." />
              </span>
            }
            className="mb-3"
          />
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="shrink-0 text-center">
              <DeliveryProgressGauge value={data.overallPct} label="Governance" size={120} />
              <p className="text-xs text-slate-500">
                {data.completedItems} / {data.totalItems} items
              </p>
            </div>
            <div className="w-full min-w-0 space-y-2">
              {data.perChecklistSummary.map((c) => (
                <Bar key={c.name} label={c.name.replace(/ Checklist$/, "")} value={c.pct} detail={`${c.completed}/${c.total}`} />
              ))}
              <p className="pt-1 text-xs text-slate-500">
                {statusCount("IN_PROGRESS")} in progress · {statusCount("NOT_STARTED")} not started
                {statusCount("AT_RISK") > 0 && ` · ${statusCount("AT_RISK")} at risk`}
                {overdueCount > 0 && <span className="font-medium text-risk-600"> · {overdueCount} overdue</span>}
              </p>
            </div>
          </div>
        </section>

        <section className={clsx(GLASS_CARD, "p-5")}>
          <CardHeader
            icon={ICONS.target}
            tone="brand"
            title={
              <span className="inline-flex items-center gap-1">
                Delivery
                <InfoTooltip text="Story points done (points × % complete) out of the project's total WBS story points — Delivery → Tasks." />
              </span>
            }
            action={
              <Link href={`${base}/delivery`} prefetch={false} className="text-xs font-medium text-brand-600 hover:text-brand-700">
                Open Delivery →
              </Link>
            }
            className="mb-3"
          />
          {data.deliveryPct == null ? (
            <p className="text-sm text-slate-400">No WBS tasks yet — add them on Delivery → Tasks.</p>
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold tracking-tight text-slate-900">{formatPct(data.deliveryPct)}</span>
                <span className="text-sm text-slate-500">
                  {data.donePoints.toFixed(1)} of {data.totalPoints.toFixed(1)} story points done
                </span>
              </div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-brand-500" style={{ width: `${data.deliveryPct * 100}%` }} />
              </div>
            </>
          )}
          {financialsVisible && (
            <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-3">
              <div>
                <p className="text-xs text-slate-500 inline-flex items-center gap-1">
                  SPI
                  <InfoTooltip text="Schedule Performance Index: story points earned ÷ committed, across closed sprints (0/100 rule). The running sprint joins when it closes. Below 1.0 is behind plan; below 0.9 turns Health red." />
                </p>
                <p className="text-xl font-bold" style={{ color: financial.latestSpi != null ? INDEX_BAND_COLORS[indexBand(financial.latestSpi)].text : undefined }}>
                  {financial.latestSpi != null ? financial.latestSpi.toFixed(2) : "—"}
                </p>
                {financial.spiHistory.length > 1 ? (
                  <SpiSparkline
                    values={financial.spiHistory}
                    color={financial.latestSpi != null ? INDEX_BAND_COLORS[indexBand(financial.latestSpi)].text : INDEX_BAND_COLORS.unfavorable.text}
                  />
                ) : (
                  <p className="text-[11px] text-slate-400">{financial.latestSpi == null ? "No closed sprint yet" : "1 closed sprint"}</p>
                )}
              </div>
              <div>
                <p className="text-xs text-slate-500 inline-flex items-center gap-1">
                  Effort Index
                  <InfoTooltip text="Story points earned ÷ competency-adjusted man-days spent, closed sprints. Above 1.0: less effort than estimated. Estimate accuracy only — doesn't affect Health." />
                </p>
                <p className="text-xl font-bold" style={{ color: financial.effortIndex != null ? INDEX_BAND_COLORS[indexBand(financial.effortIndex)].text : undefined }}>
                  {financial.effortIndex != null ? financial.effortIndex.toFixed(2) : "—"}
                </p>
                <p className="text-[11px] text-slate-400">{financial.effortIndex == null ? "No closed sprint with hours yet" : "estimate accuracy"}</p>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 4 · Money — one bar instead of four tiles. Only for those who see
          the money on Milestones & Payments, where it lives (Read full
          there): a Member or Tech Lead follows the project without it. */}
      {financialsVisible && seesContractMoney(milestonesAccess) && (
        <section className={clsx(GLASS_CARD, "p-5")}>
          <CardHeader
            icon={ICONS.money}
            tone="good"
            title="Contract & payments"
            action={
              <Link href={`${base}/milestones`} prefetch={false} className="text-xs font-medium text-brand-600 hover:text-brand-700">
                Milestones &amp; Payments →
              </Link>
            }
            className="mb-3"
          />
          {data.money.contractValue <= 0 ? (
            <p className="text-sm text-slate-400">No contract value set yet — add it on Milestones &amp; Payments.</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 space-y-2">
                <p className="text-3xl font-extrabold tracking-tight text-slate-900">{formatMoney(data.money.contractValue)}</p>
                <MoneyBar money={data.money} />
              </div>
              <div className="space-y-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Next payment</p>
                  {financial.nextPayment ? (
                    <p className="font-semibold text-slate-900">
                      {formatMoney(financial.nextPayment.amount)}
                      <span className="block text-xs font-normal text-slate-500">
                        {financial.nextPayment.name} · {financial.nextPayment.date ? formatDate(financial.nextPayment.date) : "no date set"}
                      </span>
                    </p>
                  ) : (
                    <p className="text-slate-400">{data.money.unallocated > 0 ? "None scheduled — assign the rest of the contract to milestones" : "Everything is invoiced"}</p>
                  )}
                </div>
                {financial.activeCRValue > 0 && (
                  <div>
                    <p className="text-xs text-slate-500">Approved / in-progress change requests</p>
                    <p className="font-semibold text-slate-900">{financial.activeCRValue} man-days</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 5 · Reporting depth, collapsed */}
      <DetailedReporting
        projectId={data.project.id}
        showMilestonesLink={milestonesAccess !== "NONE"}
        stageSummaryByType={data.stageSummaryByType}
        showProjectGantt={pmPlanAccess !== "NONE"}
        projectGanttRows={data.projectGanttRows}
        milestonesList={data.milestonesList}
      />
    </DashboardCanvas>
  );
}

function Bar({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="w-28 shrink-0 truncate text-slate-600">{label}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
        <span className="block h-full rounded-full bg-good-500" style={{ width: `${value * 100}%` }} />
      </span>
      <span className="w-20 shrink-0 text-right text-slate-500">
        <span className="font-semibold text-slate-700">{formatPct(value)}</span> · {detail}
      </span>
    </div>
  );
}

/** The left edge of the Health card, in the health's color. */
const HEALTH_EDGE: Record<keyof typeof RAG_COLORS, string> = { RED: "border-l-risk-600", AMBER: "border-l-warn-500", GREEN: "border-l-good-500", NONE: "border-l-slate-300" };

/** A status card's figure: a word or a name, so it may wrap to two lines. */
function Figure({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <p className="line-clamp-2 text-2xl font-extrabold leading-tight tracking-tight text-slate-900" style={style}>
      {children}
    </p>
  );
}

const Detail = ({ children }: { children: React.ReactNode }) => <div className="text-xs leading-snug text-slate-500">{children}</div>;
