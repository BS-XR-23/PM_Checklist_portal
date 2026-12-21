import Link from "next/link";
import { redirect } from "next/navigation";
import type { PresalesStage } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { AppShell } from "@/components/layout/app-shell";
import { StatTile } from "@/components/ui/stat-tile";
import { IconBadge, IconCalendar, IconClock, IconDollar, IconTarget } from "@/components/layout/icons";
import { formatMoney, formatPct } from "@/lib/format";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { dealValueUsd, summarizePipeline } from "@/lib/presales-pipeline";
import {
  DIMENSIONS,
  PERIODS,
  STUCK_DAYS,
  dealAgeing,
  forecastByMonth,
  funnel,
  headline,
  lostReasons,
  parsePeriod,
  periodStart,
  timeInStage,
  valueBy,
  winRateOverTime,
  type DashboardDeal,
} from "@/lib/presales-dashboard";
import { BarList } from "./bar-list";
import { ForecastChart, WinRateChart } from "./charts";

export const dynamic = "force-dynamic";

// Same audience as the pipeline (app/presales/page.tsx): never Client or Guest.
const VIEW_ROLES = ["ADMIN", "PM", "TPM", "PROGRAM_MANAGER"] as const;
const AGEING_ROWS = 15;

const stageLabel = (s: PresalesStage) => PRESALES_STAGE_COLORS[s].label;
const days = (n: number | null) => (n === null ? "—" : `${Math.round(n)} day${Math.round(n) === 1 ? "" : "s"}`);
const card = "rounded-xl border border-slate-200 bg-white p-4 sm:p-5";

function CardTitle({ title, note }: { title: string; note?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

/** Presales dashboard (roadmap P2.1): how the pipeline converts, where the value sits, and what's stuck. */
export default async function PresalesDashboardPage(props: { searchParams: Promise<{ period?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (!VIEW_ROLES.includes(user.role as (typeof VIEW_ROLES)[number])) redirect("/projects");

  const period = parsePeriod(searchParams.period);
  const today = new Date();
  const start = periodStart(period, today);
  const periodLabel = PERIODS.find((p) => p.key === period)!.label.toLowerCase();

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

  const deals: DashboardDeal[] = rows.map((r) => ({
    ...r,
    valueUsd: dealValueUsd(r, rate),
    ownerName: r.dealOwnerPerson?.name ?? null,
    changes: r.stateChanges,
  }));
  const pipeline = summarizePipeline(
    rows.map((r) => ({ ...r, openActionCount: r._count.actionItems })),
    rate,
    today
  );
  const head = headline(deals, start);
  const steps = funnel(deals, start, stageLabel);
  const winRates = winRateOverTime(deals, start, today);
  const reasons = lostReasons(deals, start);
  const stageTimes = timeInStage(deals, start, stageLabel);
  const forecast = forecastByMonth(deals, today);
  const ageing = dealAgeing(deals, today);
  const stuck = ageing.filter((a) => a.stuck).length;

  return (
    <AppShell user={user}>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4">
        <Link href="/presales" className="text-xs text-slate-400 hover:text-slate-600">
          ← Presales pipeline
        </Link>
        <h1 className="text-xl font-bold text-slate-900">Presales dashboard</h1>
        <p className="text-sm text-slate-500">How deals move through the pipeline, where the value sits and what&apos;s stuck. Values in USD at the portal rate.</p>
      </header>

      <main className="p-4 sm:p-6 space-y-6">
        {/* One row of filters, above every chart (dataviz interaction rule). */}
        <nav aria-label="Period" className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Won, lost and stage times over:</span>
          {PERIODS.map((p) => (
            <Link
              key={p.key}
              href={`/presales/dashboard?period=${p.key}`}
              aria-current={p.key === period ? "page" : undefined}
              className={
                p.key === period
                  ? "rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white"
                  : "rounded-full border border-slate-300 px-3 py-1 text-xs text-slate-700 hover:bg-slate-50"
              }
            >
              {p.label}
            </Link>
          ))}
          <span className="text-xs text-slate-400">Open pipeline, forecast and ageing are as of today.</span>
        </nav>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <StatTile icon={<IconDollar />} iconWrapClass="bg-indigo-50 text-indigo-600" label="Open pipeline" value={formatMoney(pipeline.openValueUsd)} subtitle={`${pipeline.openCount} open deal${pipeline.openCount === 1 ? "" : "s"}`} nowrap />
          <StatTile icon={<IconTarget />} iconWrapClass="bg-blue-50 text-blue-600" label="Weighted forecast" value={formatMoney(pipeline.weightedValueUsd)} subtitle="value × stage win %" nowrap />
          <StatTile
            icon={<IconBadge />}
            iconWrapClass="bg-emerald-50 text-emerald-600"
            label="Win rate"
            value={head.winRate === null ? "—" : formatPct(head.winRate)}
            subtitle={`${head.wonCount} won · ${head.lostCount} lost, ${periodLabel}`}
            nowrap
          />
          <StatTile
            icon={<IconCalendar />}
            iconWrapClass="bg-amber-50 text-amber-600"
            label="Average deal won"
            value={head.avgWonUsd === null ? "—" : formatMoney(head.avgWonUsd)}
            subtitle={head.avgOpenUsd === null ? "no open deals" : `open deals average ${formatMoney(head.avgOpenUsd)}`}
            nowrap
          />
          <div className="col-span-2 lg:col-span-1">
            <StatTile
              icon={<IconClock />}
              iconWrapClass="bg-slate-100 text-slate-600"
              label="Sales cycle"
              value={days(head.cycleDaysAvg)}
              subtitle={head.cycleDaysMedian === null ? "no deals won yet" : `created to won, on average · median ${days(head.cycleDaysMedian)}`}
            />
          </div>
        </div>
        {head.closedWithoutDate > 0 && (
          <p className="text-xs text-slate-500">
            {head.closedWithoutDate} closed deal{head.closedWithoutDate === 1 ? " has" : "s have"} no close date (closed before it was recorded), so {head.closedWithoutDate === 1 ? "it isn't" : "they aren't"} in the win rate, sales cycle or charts.
          </p>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <section className={card}>
            <CardTitle title="Funnel" note={`Deals created ${periodLabel}: how many reached each stage, and what share went on from the stage before. A deal created at a later stage counts as having passed the earlier ones.`} />
            <BarList
              empty="No deals created in this period."
              rows={steps.map((s) => ({
                key: s.key,
                label: s.label,
                value: s.reached,
                figure: `${s.reached}${s.conversion === null ? "" : ` · ${formatPct(s.conversion)}`}`,
                detail: s.lostHere ? `${s.lostHere} lost at this stage` : undefined,
                title: `${s.label}: ${s.reached} deal(s) reached it${s.conversion === null ? "" : `, ${formatPct(s.conversion)} of the step before`}${s.lostHere ? `; ${s.lostHere} lost here` : ""}`,
              }))}
            />
          </section>
          <section className={card}>
            <CardTitle title="Won and lost over time" note={`Deals by the month they closed, ${periodLabel}. Hover for the win rate.`} />
            <WinRateChart data={winRates} />
          </section>
        </div>

        <section className={card}>
          <CardTitle
            title="Forecast by expected close month"
            note="Open deals' full value by the month they're expected to close, split by the owner's forecast on the deal page. The weighted value (value × stage win %) is in the tooltip and table."
          />
          <ForecastChart data={forecast} />
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Open pipeline by…</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {DIMENSIONS.map((dim) => (
              <div key={dim.key} className={card}>
                <CardTitle title={dim.label} />
                <BarList
                  empty="No open deals."
                  rows={valueBy(deals, dim.key, stageLabel).map((r) => ({
                    key: r.key,
                    label: r.label,
                    value: r.valueUsd,
                    figure: formatMoney(r.valueUsd),
                    detail: `${r.count} deal${r.count === 1 ? "" : "s"} · weighted ${formatMoney(r.weightedUsd)}`,
                    muted: r.key === "" || r.key === "__other",
                  }))}
                />
              </div>
            ))}
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className={card}>
            <CardTitle title="Why deals were lost" note={`Deals lost ${periodLabel}, by the reason picked when marking them lost.`} />
            <BarList
              empty="No deals lost in this period."
              rows={reasons.map((r) => ({
                key: r.key,
                label: r.label,
                value: r.count,
                figure: `${r.count} · ${formatMoney(r.valueUsd)}`,
                muted: r.key === "NONE",
              }))}
            />
          </section>
          <section className={card}>
            <CardTitle title="Time in each stage" note={`Average days a deal spent in each stage before moving on, won or lost (stays that ended ${periodLabel}). Days on hold don't count.`} />
            <BarList
              empty="No deal has finished a stage in this period."
              rows={stageTimes.map((t) => ({
                key: t.stage,
                label: t.label,
                value: t.avgDays ?? 0,
                figure: t.avgDays === null ? "—" : days(t.avgDays),
                detail: t.stays ? `${t.stays} deal${t.stays === 1 ? "" : "s"} · median ${days(t.medianDays)}` : "no finished stays",
              }))}
            />
          </section>
        </div>

        <section className={card}>
          <CardTitle
            title="Deal ageing"
            note={`Open deals by how long they've been in their current stage. More than ${STUCK_DAYS} days, and not on hold, counts as stuck${stuck ? ` (${stuck} now)` : ""}.`}
          />
          {ageing.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">No open deals.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2 py-2 font-medium">Deal</th>
                    <th className="px-2 py-2 font-medium">Stage</th>
                    <th className="px-2 py-2 font-medium">Owner</th>
                    <th className="px-2 py-2 font-medium text-right">Value</th>
                    <th className="px-2 py-2 font-medium text-right">In stage</th>
                    <th className="px-2 py-2 font-medium text-right">Stage average</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ageing.slice(0, AGEING_ROWS).map((a) => {
                    const avg = stageTimes.find((t) => t.stage === a.stage)?.avgDays ?? null;
                    return (
                      <tr key={a.id}>
                        <td className="px-2 py-2">
                          <Link href={`/presales/${a.id}`} className="font-medium text-blue-700 hover:underline">
                            {a.name}
                          </Link>
                          {a.client && a.client.trim().toLowerCase() !== a.name.trim().toLowerCase() && <span className="ml-2 text-xs text-slate-500">{a.client}</span>}
                        </td>
                        <td className="px-2 py-2 text-slate-700">{stageLabel(a.stage)}</td>
                        <td className="px-2 py-2 text-slate-600">{a.ownerName ?? "—"}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatMoney(a.valueUsd)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {a.stuck ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                              <span aria-hidden>⚠</span> Stuck · {days(a.daysInStage)}
                            </span>
                          ) : (
                            <span className="text-slate-700">
                              {days(a.daysInStage)}
                              {a.onHold && <span className="ml-1 text-xs text-slate-500">(on hold)</span>}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-slate-500">{days(avg)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {ageing.length > AGEING_ROWS && <p className="mt-2 text-xs text-slate-500">Showing the {AGEING_ROWS} longest of {ageing.length} open deals.</p>}
            </div>
          )}
        </section>
      </main>
    </AppShell>
  );
}
