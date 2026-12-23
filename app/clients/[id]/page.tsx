import Link from "next/link";
import clsx from "clsx";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { AppShell } from "@/components/layout/app-shell";
import { MoneyBar } from "@/components/ui/money-bar";
import { formatDate, formatMoney, formatPct, formatShortDate } from "@/lib/format";
import { RAG_COLORS, RAG_LABELS } from "@/lib/rag";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { LOST_REASON_LABELS } from "@/lib/presales-stage";
import { PORTFOLIO_PROJECT_INCLUDE, buildPortfolioRow } from "@/lib/portfolio-data";
import { STAGE_WIN_PROBABILITY, closeCountdownLabel, dealFlags, dealValueUsd, summarizePipeline } from "@/lib/presales-pipeline";
import { canEditClients, canManageClients, canViewClientPages, projectMoney, projectOrder, seesAllClientMoney, sumMoney } from "@/lib/client-summary";
import { can } from "@/lib/access-core";
import { CLIENT_KIND_LABELS, clientKind, moneyColumns } from "@/lib/client-list-core";
import { ClientMenu, ContactLine, ContactsPanel, EditClientButton, NotesEditor } from "../client-editors";
import { DealTabs } from "./deal-tabs";

export const dynamic = "force-dynamic";

const card = "rounded-xl border border-slate-200 bg-white p-4 sm:p-5";
const th = "px-2 py-2 text-left text-xs font-medium uppercase tracking-wide text-slate-500";
const thRight = `${th} text-right`;
const td = "px-2 py-2.5 whitespace-nowrap";
const money = `${td} text-right tabular-nums`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const KIND_STYLE = { active: "bg-emerald-50 text-emerald-700", past: "bg-slate-100 text-slate-600", prospect: "bg-indigo-50 text-indigo-700", none: "bg-slate-100 text-slate-500" } as const;

function Figure({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

/**
 * A client's page (roadmap P2.4): its money and pipeline, every project past
 * and current, its deals, contacts and notes. A PM sees the projects they
 * manage, with their money, and a count of the others. Super Admin, Admin and
 * PM keep contacts and notes here; Super Admin also renames, merges and
 * deletes. The old Admin → Clients page for one client redirects here.
 */
export default async function ClientPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUser();
  if (!canViewClientPages(user)) redirect("/projects");
  const canManage = canManageClients(user);
  const canEdit = canEditClients(user);
  const allMoney = seesAllClientMoney(user);
  // Deal values: with Sees money or Presales & clients.
  const dealValues = can(user, "presales.money");

  const today = new Date();
  const [client, rate, others, mine] = await Promise.all([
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
        // Merging moves deleted projects and deals too, so deleting needs none at all.
        _count: { select: { projects: true, presalesProjects: true } },
      },
    }),
    getUsdToBdtRate(),
    canManage ? prisma.client.findMany({ where: { id: { not: params.id } }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    // A PM sees the projects they're PM of; the others only as a count.
    allMoney ? Promise.resolve(null) : prisma.projectMembership.findMany({ where: { userId: user.id, accessRole: "PM" }, select: { projectId: true } }).then((r) => new Set(r.map((m) => m.projectId))),
  ]);
  if (!client) notFound();

  const allProjects = client.projects;
  const projects = allProjects
    .filter((p) => !mine || mine.has(p.id))
    .map((p) => ({
      ...buildPortfolioRow(p, today).row,
      startDate: p.startDate,
      endDate: p.endDate,
      money: projectMoney({ contractValue: p.contractValue, milestones: p.milestones }, today),
    }))
    .sort(projectOrder);
  const total = sumMoney(projects.map((p) => p.money));
  const activeCount = projects.filter((p) => p.status === "ACTIVE").length;
  const cols = moneyColumns(projects);

  const deals = client.presalesProjects.map(({ _count, ...d }) => ({ ...d, openActionCount: _count.actionItems, valueUsd: dealValues ? dealValueUsd(d, rate) : 0 }));
  const pipeline = summarizePipeline(deals, rate, today);
  const openDeals = deals
    .filter((d) => d.outcome === "OPEN")
    .map((d) => ({ ...d, closeInDays: dealFlags(d, today).closeInDays }))
    .sort((a, b) => (a.expectedCloseDate?.getTime() ?? Infinity) - (b.expectedCloseDate?.getTime() ?? Infinity) || b.valueUsd - a.valueUsd);
  const closedDeals = deals.filter((d) => d.outcome !== "OPEN").sort((a, b) => (b.closedAt?.getTime() ?? 0) - (a.closedAt?.getTime() ?? 0));
  const nextClose = openDeals.find((d) => d.expectedCloseDate);

  const otherProjects = allProjects.length - projects.length;
  const kind = clientKind({ projects: allProjects.length, active: allProjects.filter((p) => p.status === "ACTIVE").length, deals: openDeals.length });
  const info = { id: client.id, name: client.name, industry: client.industry, linked: client._count.projects + client._count.presalesProjects };

  const pipelineFigures = (
    <>
      {dealValues ? (
        <Figure label="Open pipeline" value={formatMoney(pipeline.openValueUsd)} sub={pipeline.openCount ? `${plural(pipeline.openCount, "open deal")} · weighted ${formatMoney(pipeline.weightedValueUsd)}` : "no open deals"} />
      ) : (
        <Figure label="Open deals" value={String(pipeline.openCount)} sub="deal values need Sees money" />
      )}
      <Figure
        label="Next expected close"
        value={nextClose ? formatShortDate(nextClose.expectedCloseDate) : "—"}
        sub={
          nextClose ? (
            <>
              <span className={clsx(nextClose.closeInDays !== null && nextClose.closeInDays < 0 && "font-medium text-red-700")}>{closeCountdownLabel(nextClose.closeInDays)}</span> · {nextClose.name}
            </>
          ) : openDeals.length ? (
            "no close dates set"
          ) : undefined
        }
      />
      <Figure
        label="Won & lost"
        value={pipeline.wonCount + pipeline.lostCount ? `${pipeline.wonCount} won · ${pipeline.lostCount} lost` : "—"}
        sub={pipeline.winRate !== null ? `${dealValues ? `${formatMoney(pipeline.wonValueUsd)} won · ` : ""}win rate ${formatPct(pipeline.winRate)}` : "nothing closed yet"}
      />
    </>
  );

  return (
    <AppShell user={user}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <Link href="/clients" className="text-xs text-slate-500 hover:text-slate-800">
            ← All clients
          </Link>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="text-xl font-bold text-slate-900">{client.name}</h1>
            <span className={clsx("rounded-full px-2 py-0.5 text-xs font-medium", KIND_STYLE[kind])}>{CLIENT_KIND_LABELS[kind]}</span>
          </div>
          <p className="text-sm text-slate-500">{[client.industry, plural(allProjects.length, "project"), plural(deals.length, "presales deal")].filter(Boolean).join(" · ")}</p>
        </div>
        {canManage && (
          <div className="flex shrink-0 items-center gap-2">
            <EditClientButton client={info} />
            <ClientMenu client={info} others={others} />
          </div>
        )}
      </header>

      <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
        {projects.length > 0 ? (
          <div className={clsx("grid gap-4", deals.length > 0 && "lg:grid-cols-3")}>
            <section aria-label="Money" className={clsx(card, "space-y-3", deals.length > 0 && "lg:col-span-2")}>
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
                <Figure
                  label={allMoney ? "Contract value" : "Contract value, your projects"}
                  value={formatMoney(total.contractValue)}
                  sub={`${plural(projects.length, allMoney ? "project" : "project you manage")}, ${activeCount} active`}
                />
                {total.contractValue > 0 && (
                  <Figure label="Collected" value={formatMoney(total.collected)} sub={`${formatPct(total.collected / total.contractValue)} of the contract value`} />
                )}
                {total.awaiting > 0 && <Figure label="Outstanding" value={formatMoney(total.awaiting)} sub="invoiced, not paid yet" />}
              </div>
              {total.contractValue > 0 ? (
                <MoneyBar money={total} />
              ) : (
                <p className="text-sm text-slate-400">No contract value on its projects yet: set it on each project&apos;s Setup.</p>
              )}
            </section>
            {/* No deals at all: the Presales deals card below says so; no empty pipeline figures here. */}
            {deals.length > 0 && (
              <section aria-label="Pipeline" className={clsx(card, "space-y-4")}>
                {pipelineFigures}
              </section>
            )}
          </div>
        ) : (
          <section aria-label="Pipeline" className={clsx(card, "grid gap-4 sm:grid-cols-3")}>
            {pipelineFigures}
          </section>
        )}

        <section className={card}>
          <h2 className="text-sm font-semibold text-slate-900">Projects</h2>
          <p className="mb-3 text-xs text-slate-500">Current projects first, then archived ones. Money is from each project&apos;s Milestones &amp; Payments, as on the Portfolio.</p>
          {projects.length === 0 ? (
            <p className="py-2 text-sm text-slate-400">
              {otherProjects > 0
                ? `This client has ${plural(otherProjects, "project")}, none of them yours, so they and their money aren't shown here.`
                : "No projects yet. A won deal's project shows here."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100">
                    <th className={th}>Project</th>
                    <th className={th}>Stage</th>
                    <th className={th}>Health</th>
                    <th className={th}>PM</th>
                    <th className={th}>Next milestone</th>
                    <th className={`${th} hidden lg:table-cell`}>Dates</th>
                    <th className={thRight}>Contract</th>
                    {cols.collected && <th className={thRight}>Collected</th>}
                    {cols.outstanding && <th className={thRight}>Outstanding</th>}
                    {cols.notInvoiced && <th className={thRight}>Not invoiced</th>}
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
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className={`${td} text-slate-600`}>{p.pmName ?? <span className="text-slate-300">—</span>}</td>
                      <td className={`${td} text-slate-600`}>
                        {p.status === "ACTIVE" && p.nextMilestone ? (
                          <>
                            <span className="tabular-nums">{formatShortDate(p.nextMilestone.date)}</span> <span className="text-slate-500">· {p.nextMilestone.name}</span>
                          </>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className={`${td} hidden text-slate-500 lg:table-cell`}>
                        {p.startDate || p.endDate ? `${formatDate(p.startDate)} – ${formatDate(p.endDate)}` : <span className="text-slate-300">—</span>}
                      </td>
                      <td className={`${money} ${p.money.contractValue > 0 ? "" : "text-slate-300"}`}>{p.money.contractValue > 0 ? formatMoney(p.money.contractValue) : "—"}</td>
                      {cols.collected && <td className={`${money} ${p.money.collected > 0 ? "text-emerald-700" : "text-slate-300"}`}>{p.money.collected > 0 ? formatMoney(p.money.collected) : "—"}</td>}
                      {cols.outstanding && <td className={`${money} ${p.money.awaiting > 0 ? "font-medium text-amber-800" : "text-slate-300"}`}>{p.money.awaiting > 0 ? formatMoney(p.money.awaiting) : "—"}</td>}
                      {cols.notInvoiced && <td className={`${money} text-slate-500`}>{formatMoney(p.money.scheduled + p.money.unallocated)}</td>}
                    </tr>
                  ))}
                </tbody>
                {projects.length > 1 && (
                  <tfoot>
                    <tr className="border-t border-slate-200 font-semibold text-slate-800">
                      <td className={td} colSpan={5}>
                        Total
                      </td>
                      <td className={`${td} hidden lg:table-cell`} />
                      <td className={money}>{formatMoney(total.contractValue)}</td>
                      {cols.collected && <td className={money}>{formatMoney(total.collected)}</td>}
                      {cols.outstanding && <td className={money}>{formatMoney(total.awaiting)}</td>}
                      {cols.notInvoiced && <td className={money}>{formatMoney(total.notInvoiced)}</td>}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          {projects.length > 0 && otherProjects > 0 && (
            <p className="mt-2 text-xs text-slate-500">
              And {plural(otherProjects, "other project")} of this client that you don&apos;t manage: not shown, and not in the money above.
            </p>
          )}
        </section>

        <section className={card}>
          <h2 className="text-sm font-semibold text-slate-900">Presales deals</h2>
          <p className="mb-2 text-xs text-slate-500">Values in USD at the portal&apos;s dollar rate.</p>
          {deals.length === 0 ? (
            <p className="py-2 text-sm text-slate-400">No presales deals for this client.</p>
          ) : (
            <DealTabs
              openCount={openDeals.length}
              closedCount={closedDeals.length}
              open={
                openDeals.length === 0 ? (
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
                          {dealValues && <th className={thRight}>Value</th>}
                          {dealValues && <th className={thRight}>Weighted</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {openDeals.map((d) => {
                          const overdue = d.closeInDays !== null && d.closeInDays < 0;
                          return (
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
                              <td className={`${td} text-slate-600`}>{d.dealOwnerPerson?.name ?? <span className="text-slate-300">—</span>}</td>
                              <td className={`${td} text-slate-600`}>
                                {d.expectedCloseDate ? (
                                  <>
                                    {formatDate(d.expectedCloseDate)}{" "}
                                    <span className={clsx("text-xs", overdue ? "rounded bg-red-50 px-1.5 py-0.5 font-medium text-red-700" : "text-slate-400")}>{closeCountdownLabel(d.closeInDays)}</span>
                                  </>
                                ) : (
                                  <span className="text-slate-400">No date</span>
                                )}
                              </td>
                              {dealValues && <td className={money}>{formatMoney(d.valueUsd)}</td>}
                              {dealValues && <td className={`${money} text-slate-500`}>{formatMoney(d.valueUsd * STAGE_WIN_PROBABILITY[d.stage])}</td>}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              }
              closed={
                closedDeals.length === 0 ? (
                  <p className="py-2 text-sm text-slate-400">No deal has been won or lost yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-50 text-sm">
                    {closedDeals.map((d) => (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2">
                        <span className="min-w-0">
                          <span className={clsx("mr-2 rounded-full px-1.5 py-0.5 text-[10px] font-semibold", d.outcome === "WON" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>
                            {d.outcome === "WON" ? "Won" : "Lost"}
                          </span>
                          <Link href={`/presales/${d.id}`} prefetch={false} className="font-medium text-blue-700 hover:underline">
                            {d.name}
                          </Link>
                          <span className="ml-2 text-xs text-slate-500">
                            {d.outcome === "WON" ? (
                              d.wonProject && !d.wonProject.deletedAt ? (
                                <>
                                  became{" "}
                                  <Link href={`/projects/${d.wonProject.id}/dashboard`} prefetch={false} className="hover:underline">
                                    {d.wonProject.name}
                                  </Link>
                                </>
                              ) : null
                            ) : d.lostReasonCategory ? (
                              LOST_REASON_LABELS[d.lostReasonCategory]
                            ) : null}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs tabular-nums text-slate-500">
                          {dealValues && formatMoney(d.valueUsd)}
                          {d.closedAt ? `${dealValues ? " · " : ""}${formatDate(d.closedAt)}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              }
            />
          )}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className={card}>
            <h2 className="text-sm font-semibold text-slate-900">Contacts</h2>
            <p className="mb-2 text-xs text-slate-500">People at the client, not portal accounts. To give someone access to a project, add them under Portal accounts.</p>
            {canEdit ? (
              <ContactsPanel clientId={client.id} contacts={client.contacts} />
            ) : client.contacts.length === 0 ? (
              <p className="text-sm text-slate-400">No contacts recorded.</p>
            ) : (
              <ul className="divide-y divide-slate-50">
                {client.contacts.map((c) => (
                  <li key={c.id} className="py-2">
                    <ContactLine c={c} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={card}>
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Notes</h2>
            {canEdit ? (
              <NotesEditor clientId={client.id} notes={client.notes} />
            ) : client.notes ? (
              <p className="whitespace-pre-wrap text-sm text-slate-700">{client.notes}</p>
            ) : (
              <p className="text-sm text-slate-400">No notes.</p>
            )}
          </section>
        </div>
      </main>
    </AppShell>
  );
}
