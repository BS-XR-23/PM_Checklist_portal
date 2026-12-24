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
import { CardHeader, DashboardPage, GLASS_CARD, ICONS, LIGHT_BUTTON, PageHero, chipClass, type PillTone } from "@/components/ui/dashboard";
import { PrintButton } from "@/components/ui/print-button";
import { IconCalendar, IconDownload } from "@/components/layout/icons";
import { PortfolioTabs } from "../portfolio-tabs";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

/** A yyyy-mm-dd day as "24 Dec" (the date itself, whatever the server's time zone). */
const day = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" });

function show(v: number | string | null | undefined, f: SummaryFigure["format"]): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  return f === "money" ? formatMoney(v) : f === "pct" ? formatPct(v) : String(v);
}

const SECTION_LOOK: Record<SummarySection["id"], { icon: string; tone: PillTone }> = {
  headline: { icon: ICONS.layers, tone: "neutral" },
  delivery: { icon: ICONS.check, tone: "good" },
  money: { icon: ICONS.money, tone: "good" },
  presales: { icon: ICONS.target, tone: "brand" },
  risk: { icon: ICONS.shield, tone: "risk" },
};

function Figure({ f, prevLabel }: { f: SummaryFigure; prevLabel: string }) {
  return (
    <div className="min-w-0 break-inside-avoid rounded-xl border border-slate-100 bg-white/70 p-3">
      <p className="text-xs font-medium text-slate-500">{f.label}</p>
      <p className={clsx("mt-0.5 font-extrabold tracking-tight text-slate-900", f.format === "text" ? "text-sm" : "text-2xl tabular-nums")}>{show(f.now, f.format)}</p>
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
        <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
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
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: RAG_COLORS[k].solid }} />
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
  if (view.money) {
    notes.push("Money comes from the payment tranches on milestones (contract value × payment %). Earned is counted on the date the milestone was done, Invoiced on the invoice date and Collected on the date it was paid.");
    const { invoiced: noInvoiceDate, paid: noPaidDate } = report.money.undated;
    if (noInvoiceDate || noPaidDate)
      notes.push(
        `Some tranches were billed before the portal kept invoice dates and have none, so they're not in Invoiced or Collected: ${[
          noInvoiceDate && `${noInvoiceDate} with no invoice date`,
          noPaidDate && `${noPaidDate} paid with no paid date`,
        ].filter(Boolean).join(", ")}. Add the dates on the project's Milestones tab.`
      );
  }
  else notes.push("Money is hidden: it needs Sees money.");
  notes.push("Figures marked “Today” are as of today, whatever the period.");

  return (
    <AppShell user={user}>
      <DashboardPage>
        <PageHero
          icon={ICONS.chart}
          title="Portfolio Summary"
          subtitle="What happened in a period, against the one before: for a monthly or quarterly report. The Overview is the live picture."
          actions={
            <>
              <PrintButton className={LIGHT_BUTTON} />
              <a href={`/api/portfolio/summary/export${periodQuery(period)}`} className={LIGHT_BUTTON}>
                <IconDownload className="h-4 w-4" />
                Excel
              </a>
            </>
          }
        />
        <PortfolioTabs active="Summary" viewer={user} />

        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 print:hidden">
          <nav aria-label="Period" className="flex flex-wrap gap-1">
            {SUMMARY_PERIODS.filter((p) => p.key !== "custom").map((p) => (
              <Link
                key={p.key}
                href={`/portfolio/summary${periodQuery({ key: p.key, range: period.range })}`}
                prefetch={false}
                aria-current={period.key === p.key ? "page" : undefined}
                className={chipClass(period.key === p.key)}
              >
                {p.label}
              </Link>
            ))}
          </nav>
          <form action="/portfolio/summary" method="get" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="period" value="custom" />
            <label className="text-xs text-slate-500">
              From
              <input type="date" name="from" defaultValue={customFrom} max={todayYmd} required className="mt-0.5 block min-h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700" />
            </label>
            <label className="text-xs text-slate-500">
              To
              <input type="date" name="to" defaultValue={customTo} required className="mt-0.5 block min-h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700" />
            </label>
            <button type="submit" className={chipClass(period.key === "custom")}>
              Custom range
            </button>
          </form>
        </div>

        {period.error && (
          <p role="alert" className="rounded-xl border border-warn-200 bg-warn-50 px-3 py-2 text-sm text-warn-800">
            {period.error} Showing this month instead.
          </p>
        )}

        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
            {period.label}
            {period.current && <span className="font-normal text-slate-500"> so far (to {day(todayYmd)})</span>}
          </h2>
          <p className="text-sm text-slate-500">
            {day(period.range.from)} – {day(lastDay(period.range))}, compared with {period.prevLabel}.
          </p>
        </div>

        {report.attention.length > 0 && (
          <section className="break-inside-avoid rounded-2xl border border-warn-200 bg-warn-50/85 p-5 backdrop-blur">
            <CardHeader icon={ICONS.alert} tone="warn" title={`Got worse since ${period.prevLabel} (${report.attention.length})`} />
            <ul className="divide-y divide-warn-100">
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
            <section key={s.id} aria-label={s.title} className={clsx(GLASS_CARD, "p-5 print:border-slate-200 print:shadow-none")}>
              <CardHeader
                icon={look.icon}
                tone={look.tone}
                title={s.title}
                action={
                  s.id === "presales" ? (
                    <Link href="/presales/dashboard" prefetch={false} className="whitespace-nowrap text-xs font-medium text-brand-600 hover:text-brand-700 print:hidden">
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
      </DashboardPage>
    </AppShell>
  );
}
