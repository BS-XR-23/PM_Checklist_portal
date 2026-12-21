import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { HeaderBar } from "@/components/ui/header-bar";
import { clientNameKey, likelyDuplicates } from "@/lib/client-core";
import { AddClientForm, DuplicateGroup } from "./clients-client";

export const dynamic = "force-dynamic";

/** Admin → Clients (roadmap P1.1): every client company, likely duplicates to merge, and new clients. */
export default async function ClientsPage(props: { searchParams: Promise<{ q?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/projects");

  const clients = await prisma.client.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, industry: true, _count: { select: { projects: true, presalesProjects: true, contacts: true } } },
  });
  const rows = clients.map((c) => ({ id: c.id, name: c.name, industry: c.industry, projects: c._count.projects, deals: c._count.presalesProjects, contacts: c._count.contacts }));
  const q = clientNameKey(searchParams.q);
  const shown = q ? rows.filter((r) => r.name.toLowerCase().includes(q) || (r.industry ?? "").toLowerCase().includes(q)) : rows;
  const duplicates = likelyDuplicates(rows);

  return (
    <AppShell user={user}>
      <HeaderBar
        title="Clients"
        subtitle="The client companies projects and presales deals belong to. Merge the same company entered under different names; every change is in the Audit Log."
      />
      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        {duplicates.length > 0 && (
          <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
            <h2 className="text-sm font-semibold text-slate-900">Possibly the same client ({duplicates.length})</h2>
            <p className="mt-1 text-xs text-slate-600">
              These names differ only in case, punctuation or words like Ltd and Limited. Pick the name to keep and merge: the others&apos; projects, deals and contacts move to it, and every one of
              them then shows that name, in reports too. Not the same company? Leave them.
            </p>
            <div className="mt-3 space-y-3">
              {duplicates.map((g) => (
                <DuplicateGroup key={g.map((c) => c.id).join()} clients={g} />
              ))}
            </div>
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">
              {shown.length === rows.length ? `All clients (${rows.length})` : `${shown.length} of ${rows.length} clients`}
            </h2>
            <form className="flex gap-2">
              <input name="q" defaultValue={searchParams.q ?? ""} placeholder="Search name or industry" className="rounded-md border border-slate-300 px-2.5 py-1.5 text-sm" />
              <button className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Search</button>
            </form>
          </div>
          {rows.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No clients yet. They&apos;re added when a project or deal names one, or below.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2 font-medium">Client</th>
                    <th className="px-4 py-2 font-medium">Industry</th>
                    <th className="px-4 py-2 font-medium text-right">Projects</th>
                    <th className="px-4 py-2 font-medium text-right">Deals</th>
                    <th className="px-4 py-2 font-medium text-right">Contacts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <Link href={`/admin/clients/${r.id}`} className="font-medium text-blue-700 hover:underline">
                          {r.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{r.industry ?? "—"}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{r.projects}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{r.deals}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{r.contacts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Add a client</h2>
          <p className="mt-1 text-xs text-slate-500">Usually not needed: typing a new client on a project or deal adds it. Use this to set one up before its first deal.</p>
          <AddClientForm />
        </section>
      </main>
    </AppShell>
  );
}
