import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { AppShell } from "@/components/layout/app-shell";
import { likelyDuplicates } from "@/lib/client-core";
import { dealValueUsd } from "@/lib/presales-pipeline";
import { can } from "@/lib/access-core";
import { canEditClients, canManageClients, canViewClientPages, projectMoney, seesAllClientMoney, sumMoney } from "@/lib/client-summary";
import { parseClientFilter, parseClientSort, type ClientListRow } from "@/lib/client-list-core";
import { collectedByMonth, lastMonths, projectInvoices, sumInvoices } from "@/lib/client-dashboard-core";
import { DecorBackground } from "@/components/ui/decor-background";
import { ClientsDashboard } from "./clients-table";
import { AddClientButton, DuplicateGroup } from "./client-editors";

export const dynamic = "force-dynamic";

const newest = (dates: Date[]) => (dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))).toISOString() : null);

/**
 * Clients (roadmap P2.4): every client with its projects, money and open deals.
 * A PM sees money for the projects they manage only. Super Admin, Admin and
 * PM add clients here; Super Admin merges likely duplicates. One list: the old
 * Admin → Clients screen redirects here.
 */
export default async function ClientsPage(props: { searchParams: Promise<{ q?: string; show?: string; sort?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (!canViewClientPages(user)) redirect("/projects");
  const allMoney = seesAllClientMoney(user);
  // Deal values: with Sees money or Presales & clients.
  const dealValues = can(user, "presales.money");

  const today = new Date();
  const [clients, rate, mine] = await Promise.all([
    prisma.client.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        industry: true,
        _count: { select: { contacts: true } },
        projects: {
          where: { deletedAt: null },
          select: {
            id: true,
            status: true,
            contractValue: true,
            updatedAt: true,
            milestones: { select: { id: true, name: true, status: true, plannedDate: true, forecastDate: true, actualDate: true, payment: { select: { paymentPct: true, invoiceStatus: true, invoiceDueDate: true, paidAt: true } } } },
          },
        },
        presalesProjects: { where: { deletedAt: null }, select: { outcome: true, updatedAt: true, estimatedValue: true, estimatedValueCurrency: true } },
      },
    }),
    getUsdToBdtRate(),
    // The projects whose money a PM may see: the ones they're PM of.
    allMoney ? Promise.resolve(null) : prisma.projectMembership.findMany({ where: { userId: user.id, accessRole: "PM" }, select: { projectId: true } }).then((r) => new Set(r.map((m) => m.projectId))),
  ]);

  const months = lastMonths(today);
  const rows: ClientListRow[] = clients.map((c) => {
    const open = c.presalesProjects.filter((d) => d.outcome === "OPEN");
    // Money only for the projects this viewer may see (a PM: their own).
    const visible = c.projects.filter((p) => !mine || mine.has(p.id));
    const collected = collectedByMonth(visible, months);
    return {
      id: c.id,
      name: c.name,
      industry: c.industry,
      projects: c.projects.length,
      active: c.projects.filter((p) => p.status === "ACTIVE").length,
      money: sumMoney(visible.map((p) => projectMoney(p, today))),
      invoices: sumInvoices(visible.map((p) => projectInvoices(p, today))),
      collectedByMonth: collected.amounts,
      paidUndated: collected.undated,
      openDeals: open.length,
      openValue: dealValues ? open.reduce((s, d) => s + dealValueUsd(d, rate), 0) : 0,
      lastUpdated: newest([...c.projects.map((p) => p.updatedAt), ...c.presalesProjects.map((d) => d.updatedAt)]),
    };
  });
  const duplicates = canManageClients(user) ? likelyDuplicates(clients.map((c) => ({ id: c.id, name: c.name, projects: c.projects.length, deals: c.presalesProjects.length, contacts: c._count.contacts }))) : [];

  return (
    <AppShell user={user}>
      <div className="relative min-h-screen overflow-hidden bg-[#F3F6FB]">
        <DecorBackground />
        <div className="relative mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
          <header className="flex flex-wrap items-center gap-4 pt-1">
            <span
              aria-hidden
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-sky-400 text-white shadow-[0_12px_28px_rgba(37,99,235,0.35)]"
            >
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20M8 7h4M8 11h4M8 15h4" />
              </svg>
            </span>
            <div className="min-w-0 flex-1 basis-64">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">Clients</h1>
              <p className="max-w-2xl text-sm text-slate-600">Signed work, money in, money owed and presales deals, client by client.</p>
            </div>
            {canEditClients(user) && <AddClientButton clients={clients.map((c) => ({ id: c.id, name: c.name }))} />}
          </header>

          {duplicates.length > 0 && (
            <details className="rounded-2xl border border-warn-200 bg-warn-50/90 p-4 backdrop-blur">
              <summary className="cursor-pointer text-sm font-semibold text-slate-900">
                Possibly the same client ({duplicates.length} {duplicates.length === 1 ? "group" : "groups"})
              </summary>
              <p className="mt-2 text-xs text-slate-600">
                These names differ only in case, punctuation or words like Ltd and Limited. Pick the name to keep and merge: the others&apos; projects, deals and contacts move to it, and every one of
                them then shows that name, in reports too. Not the same company? Leave them.
              </p>
              <div className="mt-3 space-y-3">
                {duplicates.map((g) => (
                  <DuplicateGroup key={g.map((c) => c.id).join()} clients={g} />
                ))}
              </div>
            </details>
          )}
          <ClientsDashboard
            rows={rows}
            months={months}
            ownMoneyOnly={!allMoney}
            dealValues={dealValues}
            initial={{ q: searchParams.q ?? "", show: parseClientFilter(searchParams.show), sort: parseClientSort(searchParams.sort) }}
          />
        </div>
      </div>
    </AppShell>
  );
}
