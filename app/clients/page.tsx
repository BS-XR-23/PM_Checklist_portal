import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { AppShell } from "@/components/layout/app-shell";
import { formatMoney } from "@/lib/format";
import { clientNameKey } from "@/lib/client-core";
import { dealValueUsd } from "@/lib/presales-pipeline";
import { canViewClientPages, projectMoney, sumMoney } from "@/lib/client-summary";

export const dynamic = "force-dynamic";

const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-slate-500";
const thRight = `${th} text-right`;
const td = "px-3 py-2.5 whitespace-nowrap";
const money = `${td} text-right tabular-nums`;

/** Clients (roadmap P2.4): every client with its projects, money and open deals. */
export default async function ClientsPage(props: { searchParams: Promise<{ q?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (!canViewClientPages(user.role)) redirect("/projects");

  const today = new Date();
  const [clients, rate] = await Promise.all([
    prisma.client.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        industry: true,
        projects: {
          where: { deletedAt: null },
          select: {
            status: true,
            contractValue: true,
            milestones: { select: { id: true, name: true, status: true, plannedDate: true, forecastDate: true, actualDate: true, payment: { select: { paymentPct: true, invoiceStatus: true } } } },
          },
        },
        presalesProjects: { where: { deletedAt: null, outcome: "OPEN" }, select: { estimatedValue: true, estimatedValueCurrency: true } },
      },
    }),
    getUsdToBdtRate(),
  ]);

  const rows = clients.map((c) => ({
    id: c.id,
    name: c.name,
    industry: c.industry,
    projects: c.projects.length,
    active: c.projects.filter((p) => p.status === "ACTIVE").length,
    money: sumMoney(c.projects.map((p) => projectMoney(p, today))),
    openDeals: c.presalesProjects.length,
    openValue: c.presalesProjects.reduce((s, d) => s + dealValueUsd(d, rate), 0),
  }));
  // By name, ignoring case ("acme" beside "ACME Ltd."), unlike the database's byte order.
  rows.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  const q = clientNameKey(searchParams.q);
  const shown = q ? rows.filter((r) => r.name.toLowerCase().includes(q) || (r.industry ?? "").toLowerCase().includes(q)) : rows;

  return (
    <AppShell user={user}>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Clients</h1>
          <p className="text-sm text-slate-500">Every client: its projects, what they&apos;re worth, what&apos;s been collected and what&apos;s outstanding, and open presales deals.</p>
        </div>
        {user.role === "ADMIN" && (
          <Link href="/admin/clients" className="shrink-0 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Manage clients
          </Link>
        )}
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 space-y-4">
        <form className="flex gap-2" role="search">
          <input
            name="q"
            defaultValue={searchParams.q ?? ""}
            placeholder="Search by name or industry"
            aria-label="Search clients"
            className="w-full max-w-sm rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Search</button>
          {q && (
            <Link href="/clients" className="self-center text-xs text-slate-500 hover:text-slate-800">
              Clear
            </Link>
          )}
        </form>

        <div className="rounded-xl border border-slate-200 bg-white">
          {shown.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-400">{rows.length === 0 ? "No clients yet. They're added when a project or deal names one." : "No client matches that search."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100">
                    <th className={th}>Client</th>
                    <th className={th}>Industry</th>
                    <th className={thRight}>Projects</th>
                    <th className={thRight}>Contract value</th>
                    <th className={thRight}>Collected</th>
                    <th className={thRight}>Outstanding</th>
                    <th className={thRight}>Open deals</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {shown.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/60">
                      <td className={td}>
                        <Link href={`/clients/${r.id}`} className="font-medium text-blue-700 hover:underline">
                          {r.name}
                        </Link>
                      </td>
                      <td className={`${td} text-slate-500`}>{r.industry ?? "—"}</td>
                      <td className={`${td} text-right tabular-nums text-slate-600`}>
                        {r.projects}
                        {r.projects > 0 && <span className="ml-1 text-xs text-slate-400">({r.active} active)</span>}
                      </td>
                      <td className={`${money} ${r.money.contractValue ? "" : "text-slate-400"}`}>{r.money.contractValue ? formatMoney(r.money.contractValue) : "—"}</td>
                      <td className={`${money} ${r.money.collected ? "text-emerald-700" : "text-slate-400"}`}>{r.money.collected ? formatMoney(r.money.collected) : "—"}</td>
                      <td className={`${money} ${r.money.awaiting ? "text-amber-700" : "text-slate-400"}`}>{r.money.awaiting ? formatMoney(r.money.awaiting) : "—"}</td>
                      <td className={`${money} ${r.openDeals ? "text-slate-600" : "text-slate-400"}`}>
                        {r.openDeals ? (
                          <>
                            {r.openDeals} <span className="text-xs text-slate-400">· {formatMoney(r.openValue)}</span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <p className="text-xs text-slate-500">
          Outstanding = invoiced, not paid yet. Deleted projects and deals aren&apos;t counted. Projects and deals with no client named aren&apos;t on this list.
        </p>
      </main>
    </AppShell>
  );
}
