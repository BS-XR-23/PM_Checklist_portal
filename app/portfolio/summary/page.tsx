import Link from "next/link";
import clsx from "clsx";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/rbac";
import { formatMoney, formatPct } from "@/lib/format";
import { RAG_COLORS, RAG_LABELS } from "@/lib/rag";
import { canViewPresales } from "@/lib/presales-pipeline";
import { loadSummary } from "@/lib/portfolio-summary";
import { HEALTH_ORDER, SUMMARY_PERIODS, lastDay, periodQuery, summarySections, type SummaryFigure, type SummaryReport, type SummarySection } from "@/lib/portfolio-summary-core";
import { AppShell } from "@/components/layout/app-shell";
import { SectionHeader } from "@/components/ui/section-header";
import { PrintButton } from "@/components/ui/print-button";
import { IconAlertTriangle, IconCalendar, IconCheckCircle, IconDollar, IconDownload, IconLayers, IconShield, IconTarget } from "@/components/layout/icons";
import { PortfolioTabs } from "../portfolio-tabs";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

/** A yyyy-mm-dd day as "24 Dec" (the date itself, whatever the server's time zone). */
const day = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function show(v: number | string | null | undefined, f: SummaryFigure["format"]): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  return f === "money" ? formatMoney(v) : f === "pct" ? formatPct(v) : String(v);
}

const SECTION_LOOK: Record<SummarySection["id"], { icon: React.ReactNode; wrap: string }> = {
  headline: { icon: <IconLayers />, wrap: "bg-slate-100 text-slate-700" },
  delivery: { icon: <IconCheckCircle />, wrap: "bg-emerald-50 text-emerald-700" },
  money: { icon: <IconDollar />, wrap: "bg-amber-50 text-amber-700" },
  presales: { icon: <IconTarget />, wrap: "bg-indigo-50 text-indigo-700" },
  risk: { icon: <IconShield />, wrap: "bg-rose-50 text-rose-700" },
};

function Figure({ f, prevLabel }: { f: SummaryFigure; prevLabel: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-100 bg-slate-50/60 p-3 break-inside-avoid">
      <p className="text-xs font-medium text-slate-500">{f.label}</p>
      <p className={clsx("mt-0.5 font-bold text-slate-900", f.format === "text" ? "text-sm" : "text-xl tabular-nums")}>{show(f.now, f.format)}</p>
      {f.before !== undefined && (
        <p className="mt-0.5 text-[11px] text-slate-500">
          {f.before === null ? "Nothing to compare with" : `${show(f.before, f.format)} in ${prevLabel}`}
        </p>
      )}
      {f.hint && <p className="mt-0.5 text-[11px] text-slate-400">{f.hint}</p>}
    </div>
  );
}

function Health({ report, prevLabel }: { report: SummaryReport; prevLabel: string }) {
  const { health, healthBefore } = report.headline;
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Health of active projects, this period and {prevLabel}</caption>
      <thead>
        <tr className="text-left text-xs text-slate-500">
          <th className="py-1 font-medium">Health</th>
          <th className="py-1 text-right font-medium">Now</th>
          <th className="py-1 text-right font-medium">{prevLabel}</th>
        </tr>
      </thead>
      <tbody>
        {HEALTH_ORDER.map((k) => (
          <tr key={k} className="border-t border-slate-100">
            <td className="py-1.5">
              <span className="inline-flex items-center gap-2">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: RAG_COLORS[k].bg }} />
                {RAG_LABELS[k]}
              </span>
            </td>
            <td className="py-1.5 text-right font-semibold tabular-nums text-slate-900">{health[k]}</td>
            <td className="py-1.5 text-right tabular-nums text-slate-500">{healthBefore ? healthBefore[k] : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The Portfolio's Summary tab: what happened in a period against the one before,
 * for a monthly or quarterly report. The Overview is the live picture; the full
 * presales dashboard stays under Presales.
 */
export default async function PortfolioSummaryPage(props: { searchParams: Promise<{ period?: string; from?: string; to?: string }> }) {
  const query = await props.searchParams;
  const user = await requireUser();
  if (!can(user, "portfolio.view")) redirect("/projects");

  const { period, report, todayYmd } = await loadSummary(query, canViewPresales(user));
  const view = { money: can(user, "money.seeAll"), dealValues: can(user, "presales.money") };
  const sections = summarySections(report, view);
  const { headline, delivery } = report;
  const knownNow = HEALTH_ORDER.reduce((n, k) => n + headline.health[k], 0);
  const customFrom = period.range.from;
  const customTo = lastDay(period.range);

  const notes: string[] = [];
  if (!period.current && knownNow < headline.activeProjects)
    notes.push(`${headline.activeProjects - knownNow} active project${headline.activeProjects - knownNow === 1 ? " has" : "s have"} no weekly health snapshot in ${period.label}, so ${headline.activeProjects - knownNow === 1 ? "it isn't" : "they aren't"} in its health.`);
  if (!headline.healthBefore) notes.push(`There are no weekly health snapshots from ${period.prevLabel}, so health can't be compared yet. Snapshots are taken every Thursday evening.`);
  else if (headline.unknownBefore > 0)
    notes.push(`${headline.unknownBefore} active project${headline.unknownBefore === 1 ? " has" : "s have"} no snapshot from ${period.prevLabel}: left out of the comparison and of "Got worse".`);
  if (view.money) notes.push("Money comes from the payment tranches on milestones (contract value × payment %). The portal doesn't keep invoice dates, so earned money is counted on the date the milestone was done.");
  else notes.push("Money is hidden: it needs Sees money.");
  notes.push("Figures marked “Today” are as of today, whatever the period.");

  return (
    <AppShell user={user}>
      <header className="flex flex-wrap items-start justify-between gap-3 bg-white px-4 pb-1 pt-4 sm:px-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight text-slate-900">Portfolio Summary</h1>
          <p className="max-w-2xl text-sm text-slate-500">What happened in a period, against the one before: for a monthly or quarterly report. The Overview is the live picture.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2 print:hidden">
          <PrintButton />
          <a
            href={`/api/portfolio/summary/export${periodQuery(period)}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <IconDownload className="h-4 w-4" />
            Excel
          </a>
        </div>
      </header>
      <div className="print:hidden">
        <PortfolioTabs active="Summary" viewer={user} />
      </div>

      <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6 print:max-w-none print:p-0">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 print:hidden">
          <nav aria-label="Period" className="flex flex-wrap gap-1">
            {SUMMARY_PERIODS.filter((p) => p.key !== "custom").map((p) => (
              <Link
                key={p.key}
                href={`/portfolio/summary${periodQuery({ key: p.key, range: period.range })}`}
                prefetch={false}
                aria-current={period.key === p.key ? "page" : undefined}
                className={clsx("rounded-md border px-3 py-1.5 text-xs font-medium", period.key === p.key ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}
              >
                {p.label}
              </Link>
            ))}
          </nav>
          <form action="/portfolio/summary" method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="period" value="custom" />
            <label className="text-xs text-slate-500">
              From
              <input type="date" name="from" defaultValue={customFrom} max={todayYmd} required className="mt-0.5 block rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700" />
            </label>
            <label className="text-xs text-slate-500">
              To
              <input type="date" name="to" defaultValue={customTo} required className="mt-0.5 block rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700" />
            </label>
            <button type="submit" className={clsx("rounded-md border px-3 py-1.5 text-xs font-medium", period.key === "custom" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50")}>
              Custom range
            </button>
          </form>
        </div>

        {period.error && (
          <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            {period.error} Showing this month instead.
          </p>
        )}

        <div>
          <h2 className="text-lg font-bold text-slate-900">
            {period.label}
            {period.current && <span className="font-normal text-slate-500"> so far (to {day(todayYmd)})</span>}
          </h2>
          <p className="text-sm text-slate-500">
            {day(period.range.from)} – {day(lastDay(period.range))}, compared with {period.prevLabel}.
          </p>
        </div>

        {report.attention.length > 0 && (
          <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 break-inside-avoid">
            <SectionHeader icon={<IconAlertTriangle />} iconWrapClass="bg-amber-100 text-amber-700" title={`Got worse since ${period.prevLabel} (${report.attention.length})`} />
            <ul className="divide-y divide-amber-100">
              {report.attention.map((a) => (
                <li key={a.projectId} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
                  <Link href={`/projects/${a.projectId}/dashboard`} prefetch={false} className="font-semibold text-slate-900 hover:underline">
                    {a.name}
                  </Link>
                  <span className="text-slate-600">
                    {RAG_LABELS[a.from]} → <span className="font-semibold">{RAG_LABELS[a.to]}</span>
                  </span>
                  {a.reasons.length > 0 && <span className="min-w-0 text-xs text-slate-500">{a.reasons.join("; ")}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {sections.map((s) => {
          const look = SECTION_LOOK[s.id];
          const figures = s.id === "headline" ? s.figures.filter((f) => !f.label.startsWith("Health: ")) : s.figures;
          return (
            <section key={s.id} aria-label={s.title} className="rounded-xl border border-slate-200 bg-white p-4">
              <SectionHeader
                icon={look.icon}
                iconWrapClass={look.wrap}
                title={s.title}
                action={
                  s.id === "presales" ? (
                    <Link href="/presales/dashboard" prefetch={false} className="whitespace-nowrap text-xs font-medium text-indigo-600 hover:text-indigo-700 print:hidden">
                      Presales dashboard →
                    </Link>
                  ) : undefined
                }
              />
              <div className={clsx(s.id === "headline" && "grid gap-4 lg:grid-cols-[1fr_minmax(16rem,22rem)]")}>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {figures.map((f) => (
                    <Figure key={f.label} f={f} prevLabel={period.prevLabel} />
                  ))}
                </div>
                {s.id === "headline" && <Health report={report} prevLabel={period.prevLabel} />}
              </div>
              {s.id === "delivery" && (
                <div className="mt-4">
                  <h4 className="mb-1.5 flex break-after-avoid items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <IconCalendar className="h-3.5 w-3.5" /> Coming up (30 days from {day(period.current ? todayYmd : period.range.to)})
                  </h4>
                  {delivery.comingUp.length === 0 ? (
                    <p className="text-sm text-slate-400">No milestones due on active projects.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-sm">
                      {delivery.comingUp.map((c) => (
                        <li key={`${c.projectId}-${c.name}-${c.date}`} className="flex gap-3 py-1.5">
                          <span className="w-14 shrink-0 tabular-nums text-slate-500">{day(c.date)}</span>
                          <Link href={`/projects/${c.projectId}/milestones`} prefetch={false} className="min-w-0 hover:underline">
                            <span className="font-medium text-slate-900">{c.projectName}</span> <span className="text-slate-600">· {c.name}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          );
        })}

        <section aria-label="Notes" className="text-xs text-slate-500">
          <ul className="list-disc space-y-1 pl-5">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      </main>
    </AppShell>
  );
}
