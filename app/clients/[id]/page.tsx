import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { AppShell } from "@/components/layout/app-shell";
import { StatTile } from "@/components/ui/stat-tile";
import { IconCheckCircle, IconClock, IconDollar, IconLayers, IconTarget } from "@/components/layout/icons";
import { formatDate, formatMoney, formatPct } from "@/lib/format";
import { RAG_COLORS, RAG_LABELS } from "@/lib/rag";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { LOST_REASON_LABELS } from "@/lib/presales-stage";
import { PORTFOLIO_PROJECT_INCLUDE, buildPortfolioRow } from "@/lib/portfolio-data";
import { STAGE_WIN_PROBABILITY, dealValueUsd, summarizePipeline } from "@/lib/presales-pipeline";
import { canViewClientPages, projectMoney, projectOrder, sumMoney } from "@/lib/client-summary";

export const dynamic = "force-dynamic";

const card = "rounded-xl border border-slate-200 bg-white p-4 sm:p-5";
const th = "px-2 py-2 text-left text-xs font-medium uppercase tracking-wide text-slate-500";
const thRight = `${th} text-right`;
const td = "px-2 py-2 whitespace-nowrap";
const money = `${td} text-right tabular-nums`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Client page (roadmap P2.4): every project past and current with its money, open and closed deals, and contacts. */
export default async function ClientPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUser();
  if (!canViewClientPages(user.role)) redirect("/projects");

  const today = new Date();
  const [client, rate] = await Promise.all([
    prisma.client.findUnique({
      where: { id: params.id },
      include: {
        contacts: { orderBy: { createdAt: "asc" } },
        projects: { where: { deletedAt: null }, include: PORTFOLIO_PROJECT_INCLUDE },
        presalesProjects: {
          where: { deletedAt: null },
          orderBy: { createdAt: "desc" },
          include: {
            dealOwnerPerson: { select: { name: true } },
            wonProject: { select: { id: true, name: true, deletedAt: true } },
            _count: { select: { actionItems: { where: { status: { not: "Done" } } } } },
          },
        },
      },
    }),
    getUsdToBdtRate(),
  ]);
  if (!client) notFound();

  const projects = client.projects
    .map((p) => ({
      ...buildPortfolioRow(p, today).row,
      startDate: p.startDate,
      endDate: p.endDate,
      money: projectMoney({ contractValue: p.contractValue, milestones: p.milestones }, today),
    }))
    .sort(projectOrder);
  const total = sumMoney(projects.map((p) => p.money));
  const activeCount = projects.filter((p) => p.status === "ACTIVE").length;

  const deals = client.presalesProjects.map(({ _count, ...d }) => ({ ...d, openActionCount: _count.actionItems, valueUsd: dealValueUsd(d, rate) }));
  const pipeline = summarizePipeline(deals, rate, today);
  const openDeals = deals
    .filter((d) => d.outcome === "OPEN")
    .sort((a, b) => (a.expectedCloseDate?.getTime() ?? Infinity) - (b.expectedCloseDate?.getTime() ?? Infinity) || b.valueUsd - a.valueUsd);
  const closedDeals = deals
    .filter((d) => d.outcome !== "OPEN")
    .sort((a, b) => (b.closedAt?.getTime() ?? 0) - (a.closedAt?.getTime() ?? 0));

  return (
    <AppShell user={user}>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/clients" className="text-xs text-slate-400 hover:text-slate-600">
            ← All clients
          </Link>
          <h1 className="text-xl font-bold text-slate-900">{client.name}</h1>
          <p className="text-sm text-slate-500">
            {[client.industry, plural(projects.length, "project"), plural(deals.length, "presales deal")].filter(Boolean).join(" · ")}
          </p>
        </div>
        {user.role === "ADMIN" && (
          <Link
            href={`/admin/clients/${client.id}`}
            className="shrink-0 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Edit client
          </Link>
        )}
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <StatTile
            icon={<IconDollar />}
            iconWrapClass="bg-indigo-50 text-indigo-600"
            label="Contract value"
            value={formatMoney(total.contractValue)}
            subtitle={`${plural(projects.length, "project")}, ${activeCount} active`}
            nowrap
          />
          <StatTile
            icon={<IconCheckCircle />}
            iconWrapClass="bg-emerald-50 text-emerald-600"
            label="Collected"
            value={formatMoney(total.collected)}
            subtitle={total.contractValue > 0 ? `${formatPct(total.collected / total.contractValue)} of the contract value` : "no contract value yet"}
            nowrap
          />
          <StatTile
            icon={<IconClock />}
            iconWrapClass="bg-amber-50 text-amber-600"
            label="Outstanding"
            value={formatMoney(total.awaiting)}
            subtitle="invoiced, not paid yet"
            nowrap
          />
          <StatTile
            icon={<IconLayers />}
            iconWrapClass="bg-slate-100 text-slate-600"
            label="Not invoiced yet"
            value={formatMoney(total.notInvoiced)}
            subtitle={total.unallocated > 0 ? `${formatMoney(total.unallocated)} not on any milestone` : "all on milestones"}
            nowrap
          />
          <div className="col-span-2 lg:col-span-1">
            <StatTile
              icon={<IconTarget />}
              iconWrapClass="bg-blue-50 text-blue-600"
              label="Open pipeline"
              value={formatMoney(pipeline.openValueUsd)}
              subtitle={pipeline.openCount ? `${plural(pipeline.openCount, "open deal")} · weighted ${formatMoney(pipeline.weightedValueUsd)}` : "no open deals"}
              nowrap
            />
          </div>
        </div>

        <section className={card}>
          <h2 className="text-sm font-semibold text-slate-900">Projects</h2>
          <p className="mb-3 text-xs text-slate-500">Current projects first, then archived ones. Money is from each project&apos;s Milestones &amp; Payments, as on the Portfolio.</p>
          {projects.length === 0 ? (
            <p className="py-4 text-sm text-slate-400">No projects for this client yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100">
                    <th className={th}>Project</th>
                    <th className={th}>Stage</th>
                    <th className={th}>Health</th>
                    <th className={th}>PM</th>
                    <th className={th}>Dates</th>
                    <th className={thRight}>Contract</th>
                    <th className={thRight}>Collected</th>
                    <th className={thRight}>Outstanding</th>
                    <th className={thRight}>Not invoiced</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {projects.map((p) => (
                    <tr key={p.id}>
                      <td className={td}>
                        <Link href={`/projects/${p.id}/dashboard`} prefetch={false} className="font-medium text-blue-700 hover:underline">
                          {p.name}
                        </Link>
                        {p.status === "ARCHIVED" && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">Archived</span>}
                      </td>
                      <td className={`${td} text-slate-600`}>{p.stage}</td>
                      <td className={td}>
                        {p.status === "ACTIVE" ? (
                          <span
                            className="inline-flex rounded-full px-2 py-0.5 text-xs font-medium"
                            style={{ backgroundColor: RAG_COLORS[p.rag].bg, color: RAG_COLORS[p.rag].text }}
                            title={p.healthReasons.join("; ") || undefined}
                          >
                            {RAG_LABELS[p.rag]}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className={`${td} text-slate-600`}>{p.pmName ?? "—"}</td>
                      <td className={`${td} text-slate-500`}>
                        {p.startDate || p.endDate ? `${formatDate(p.startDate)} – ${formatDate(p.endDate)}` : "—"}
                      </td>
                      <td className={`${money} ${p.money.contractValue > 0 ? "" : "text-slate-400"}`}>{formatMoney(p.money.contractValue)}</td>
                      <td className={`${money} ${p.money.collected > 0 ? "text-emerald-700" : "text-slate-400"}`}>{formatMoney(p.money.collected)}</td>
                      <td className={`${money} ${p.money.awaiting > 0 ? "text-amber-700" : "text-slate-400"}`}>{formatMoney(p.money.awaiting)}</td>
                      <td className={`${money} text-slate-500`}>{formatMoney(p.money.scheduled + p.money.unallocated)}</td>
                    </tr>
                  ))}
                </tbody>
                {projects.length > 1 && (
                  <tfoot>
                    <tr className="border-t border-slate-200 font-semibold text-slate-800">
                      <td className={td} colSpan={5}>
                        Total
                      </td>
                      <td className={money}>{formatMoney(total.contractValue)}</td>
                      <td className={money}>{formatMoney(total.collected)}</td>
                      <td className={money}>{formatMoney(total.awaiting)}</td>
                      <td className={money}>{formatMoney(total.notInvoiced)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </section>

        <section className={card}>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Open deals</h2>
              <p className="text-xs text-slate-500">Presales deals not yet won or lost, soonest expected close first. Values in USD at the portal&apos;s dollar rate.</p>
            </div>
            {(pipeline.wonCount > 0 || pipeline.lostCount > 0) && (
              <p className="text-xs text-slate-600">
                {pipeline.wonCount} won ({formatMoney(pipeline.wonValueUsd)}) · {pipeline.lostCount} lost
                {pipeline.winRate !== null && <> · win rate {formatPct(pipeline.winRate)}</>}
              </p>
            )}
          </div>
          {openDeals.length === 0 ? (
            <p className="py-2 text-sm text-slate-400">No open deals.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100">
                    <th className={th}>Deal</th>
                    <th className={th}>Stage</th>
                    <th className={th}>Owner</th>
                    <th className={th}>Expected close</th>
                    <th className={thRight}>Value</th>
                    <th className={thRight}>Weighted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {openDeals.map((d) => (
                    <tr key={d.id}>
                      <td className={td}>
                        <Link href={`/presales/${d.id}`} prefetch={false} className="font-medium text-blue-700 hover:underline">
                          {d.name}
                        </Link>
                        {d.onHold && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">On hold</span>}
                      </td>
                      <td className={`${td} text-slate-600`}>
                        {PRESALES_STAGE_COLORS[d.stage].label} <span className="text-slate-400">{formatPct(STAGE_WIN_PROBABILITY[d.stage])}</span>
                      </td>
                      <td className={`${td} text-slate-600`}>{d.dealOwnerPerson?.name ?? "—"}</td>
                      <td className={`${td} ${d.expectedCloseDate && d.expectedCloseDate < today ? "text-red-700" : "text-slate-600"}`}>{formatDate(d.expectedCloseDate)}</td>
                      <td className={money}>{formatMoney(d.valueUsd)}</td>
                      <td className={`${money} text-slate-500`}>{formatMoney(d.valueUsd * STAGE_WIN_PROBABILITY[d.stage])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {closedDeals.length > 0 && (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-800">Closed deals ({closedDeals.length})</summary>
              <ul className="mt-2 divide-y divide-slate-50 text-sm">
                {closedDeals.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-1.5">
                    <span className="min-w-0">
                      <Link href={`/presales/${d.id}`} prefetch={false} className="font-medium text-blue-700 hover:underline">
                        {d.name}
                      </Link>
                      <span className="ml-2 text-xs text-slate-500">
                        {d.outcome === "WON" ? (
                          d.wonProject && !d.wonProject.deletedAt ? (
                            <>
                              Won → <Link href={`/projects/${d.wonProject.id}/dashboard`} prefetch={false} className="hover:underline">{d.wonProject.name}</Link>
                            </>
                          ) : (
                            "Won"
                          )
                        ) : (
                          `Lost${d.lostReasonCategory ? `: ${LOST_REASON_LABELS[d.lostReasonCategory]}` : ""}`
                        )}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                      {formatMoney(d.valueUsd)}
                      {d.closedAt ? ` · ${formatDate(d.closedAt)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className={card}>
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Contacts</h2>
            {client.contacts.length === 0 ? (
              <p className="text-sm text-slate-400">No contacts recorded.{user.role === "ADMIN" ? " Add them under Edit client." : ""}</p>
            ) : (
              <ul className="divide-y divide-slate-50 text-sm">
                {client.contacts.map((c) => (
                  <li key={c.id} className="py-2">
                    <p className="font-medium text-slate-800">
                      {c.name}
                      {c.role && <span className="ml-2 text-xs font-normal text-slate-500">{c.role}</span>}
                    </p>
                    <p className="text-xs text-slate-500">
                      {c.email && (
                        <a href={`mailto:${c.email}`} className="text-blue-700 hover:underline">
                          {c.email}
                        </a>
                      )}
                      {c.email && c.phone && " · "}
                      {c.phone}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={card}>
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Notes</h2>
            {client.notes ? <p className="whitespace-pre-wrap text-sm text-slate-700">{client.notes}</p> : <p className="text-sm text-slate-400">No notes.</p>}
          </section>
        </div>
      </main>
    </AppShell>
  );
}
