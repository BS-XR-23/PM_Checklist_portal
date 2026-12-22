import { redirect } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { NewPresalesForm } from "../new-presales-form";
import { clientNames } from "@/lib/clients";
import { canViewPresales, canWritePresales } from "@/lib/presales-pipeline";
import { loadLeadSource } from "@/lib/presales-lead-source-server";

export const dynamic = "force-dynamic";

/**
 * New opportunity. With ?fromCr=<id> or ?fromProject=<id> (roadmap P2.5) the
 * form starts from that change request or closed project and the deal links
 * back to it.
 */
export default async function NewPresalesPage(props: { searchParams: Promise<{ fromCr?: string; fromProject?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (!canViewPresales(user.role)) redirect("/projects");
  if (!canWritePresales(user.role)) redirect("/presales");

  const fromSource = Boolean(searchParams.fromCr || searchParams.fromProject);
  const [people, clients, loaded] = await Promise.all([
    prisma.person.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    clientNames(),
    fromSource ? loadLeadSource(user, { changeRequestId: searchParams.fromCr, projectId: searchParams.fromProject }) : Promise.resolve(null),
  ]);
  if (loaded && !loaded.ok && loaded.reason === "exists") redirect(`/presales/${loaded.dealId}`);
  const source = loaded?.ok ? loaded : null;

  return (
    <AppShell user={user}>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4">
        <Link href="/presales" className="text-xs text-slate-400 hover:text-slate-600">← Presales</Link>
        <h1 className="text-lg font-semibold text-slate-900">
          {source ? (source.source.crCode ? `New lead from ${source.source.crCode}` : "New follow-on lead") : "New opportunity"}
        </h1>
        <p className="text-sm text-slate-500">Get the deal on the pipeline board — next steps, decisions, and the rest of the details go on the deal page.</p>
      </header>

      <main className="p-4 sm:p-6 space-y-4">
        {loaded && !loaded.ok ? (
          <div className="max-w-3xl rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {loaded.reason === "not-allowed"
              ? "Only a Super Admin or the project's PM can start a presales lead from its change requests or from the project."
              : "That change request or project wasn't found. It may have been deleted."}{" "}
            <Link href="/presales/new" className="font-medium underline">
              Start a blank opportunity instead
            </Link>
          </div>
        ) : (
          <NewPresalesForm people={people} clientNames={clients} prefill={source?.prefill} source={source?.source} />
        )}
      </main>
    </AppShell>
  );
}
