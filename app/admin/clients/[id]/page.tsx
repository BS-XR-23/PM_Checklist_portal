import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { HeaderBar } from "@/components/ui/header-bar";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { ClientDetailsForm, ContactsPanel, DeleteClientButton, MergeIntoThis } from "../clients-client";

export const dynamic = "force-dynamic";

const card = "rounded-xl border border-slate-200 bg-white p-4";

/** One client: details, contacts, its projects and deals, and merging another client into it. */
export default async function ClientPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/projects");

  const [client, others] = await Promise.all([
    prisma.client.findUnique({
      where: { id: params.id },
      include: {
        contacts: { orderBy: { createdAt: "asc" } },
        projects: { orderBy: { createdAt: "desc" }, select: { id: true, name: true, status: true, deletedAt: true } },
        presalesProjects: { orderBy: { createdAt: "desc" }, select: { id: true, name: true, stage: true, outcome: true, deletedAt: true } },
      },
    }),
    prisma.client.findMany({ where: { id: { not: params.id } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!client) notFound();
  const linked = client.projects.length + client.presalesProjects.length;
  const dealState = (d: (typeof client.presalesProjects)[number]) => (d.outcome === "OPEN" ? PRESALES_STAGE_COLORS[d.stage].label : d.outcome === "WON" ? "Won" : "Lost");

  return (
    <AppShell user={user}>
      <HeaderBar title={client.name} subtitle={client.industry ?? "Client"} />
      <main className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link href="/admin/clients" className="text-xs text-slate-500 hover:text-slate-800">
            ← All clients
          </Link>
          <Link href={`/clients/${client.id}`} className="text-xs font-medium text-blue-700 hover:underline">
            View client page: projects, money and deals →
          </Link>
        </div>

        <section className={card}>
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Details</h2>
          <ClientDetailsForm client={{ id: client.id, name: client.name, industry: client.industry, notes: client.notes, linked }} />
        </section>

        <section className={card}>
          <h2 className="mb-1 text-sm font-semibold text-slate-900">Contacts</h2>
          <p className="mb-3 text-xs text-slate-500">People at the client: not portal accounts. To give someone access to a project, add them under Portal accounts.</p>
          <ContactsPanel clientId={client.id} contacts={client.contacts} />
        </section>

        <section className="grid gap-6 sm:grid-cols-2">
          <div className={card}>
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Projects ({client.projects.length})</h2>
            {client.projects.length === 0 ? (
              <p className="text-sm text-slate-500">None.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {client.projects.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2">
                    <Link href={`/projects/${p.id}/dashboard`} className="truncate text-blue-700 hover:underline">
                      {p.name}
                    </Link>
                    <span className="shrink-0 text-xs text-slate-500">{p.deletedAt ? "Deleted" : p.status.charAt(0) + p.status.slice(1).toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={card}>
            <h2 className="mb-2 text-sm font-semibold text-slate-900">Presales deals ({client.presalesProjects.length})</h2>
            {client.presalesProjects.length === 0 ? (
              <p className="text-sm text-slate-500">None.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {client.presalesProjects.map((d) => (
                  <li key={d.id} className="flex justify-between gap-2">
                    <Link href={`/presales/${d.id}`} className="truncate text-blue-700 hover:underline">
                      {d.name}
                    </Link>
                    <span className="shrink-0 text-xs text-slate-500">{d.deletedAt ? "Deleted" : dealState(d)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className={card}>
          <h2 className="mb-1 text-sm font-semibold text-slate-900">Merge another client into this one</h2>
          <p className="mb-3 text-xs text-slate-500">
            For the same company entered under another name. Its projects, deals and contacts move here and show &quot;{client.name}&quot;; its notes are added to these.
          </p>
          <MergeIntoThis client={{ id: client.id, name: client.name }} others={others} />
        </section>

        {linked === 0 && (
          <section className={card}>
            <DeleteClientButton clientId={client.id} name={client.name} />
          </section>
        )}
      </main>
    </AppShell>
  );
}
