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
import { ClientsTable } from "./clients-table";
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
            milestones: { select: { id: true, name: true, status: true, plannedDate: true, forecastDate: true, actualDate: true, payment: { select: { paymentPct: true, invoiceStatus: true } } } },
          },
        },
        presalesProjects: { where: { deletedAt: null }, select: { outcome: true, updatedAt: true, estimatedValue: true, estimatedValueCurrency: true } },
      },
    }),
    getUsdToBdtRate(),
    // The projects whose money a PM may see: the ones they're PM of.
    allMoney ? Promise.resolve(null) : prisma.projectMembership.findMany({ where: { userId: user.id, accessRole: "PM" }, select: { projectId: true } }).then((r) => new Set(r.map((m) => m.projectId))),
  ]);

  const rows: ClientListRow[] = clients.map((c) => {
    const open = c.presalesProjects.filter((d) => d.outcome === "OPEN");
    return {
      id: c.id,
      name: c.name,
      industry: c.industry,
      projects: c.projects.length,
      active: c.projects.filter((p) => p.status === "ACTIVE").length,
      money: sumMoney(c.projects.filter((p) => !mine || mine.has(p.id)).map((p) => projectMoney(p, today))),
      openDeals: open.length,
      openValue: dealValues ? open.reduce((s, d) => s + dealValueUsd(d, rate), 0) : 0,
      lastUpdated: newest([...c.projects.map((p) => p.updatedAt), ...c.presalesProjects.map((d) => d.updatedAt)]),
    };
  });
  const duplicates = canManageClients(user) ? likelyDuplicates(clients.map((c) => ({ id: c.id, name: c.name, projects: c.projects.length, deals: c.presalesProjects.length, contacts: c._count.contacts }))) : [];

  return (
    <AppShell user={user}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-white px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900">Clients</h1>
          <p className="max-w-2xl text-sm text-slate-500">Who we work for: each client&apos;s projects, what they&apos;re worth, what&apos;s collected and outstanding, and open presales deals.</p>
        </div>
        {canEditClients(user) && <AddClientButton clients={clients.map((c) => ({ id: c.id, name: c.name }))} />}
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
        {duplicates.length > 0 && (
          <details className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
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
        <ClientsTable rows={rows} ownMoneyOnly={!allMoney} dealValues={dealValues} initial={{ q: searchParams.q ?? "", show: parseClientFilter(searchParams.show), sort: parseClientSort(searchParams.sort) }} />
      </main>
    </AppShell>
  );
}
