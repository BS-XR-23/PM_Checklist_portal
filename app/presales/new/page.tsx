import { redirect } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { DashboardPage, ICONS, PageHero } from "@/components/ui/dashboard";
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
  if (!canViewPresales(user)) redirect("/projects");
  if (!canWritePresales(user)) redirect("/presales");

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
      <DashboardPage width="max-w-3xl">
        <PageHero
          icon={ICONS.plus}
          title={source ? (source.source.crCode ? `New lead from ${source.source.crCode}` : "New follow-on lead") : "New opportunity"}
          back={{ href: "/presales", label: "Presales" }}
          subtitle="Get the deal on the pipeline board — next steps, decisions, and the rest of the details go on the deal page."
        />
        {loaded && !loaded.ok ? (
          <div className="max-w-3xl rounded-xl border border-warn-200 bg-warn-50 p-4 text-sm text-warn-900">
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
      </DashboardPage>
    </AppShell>
  );
}
