import { redirect, notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { AppShell } from "@/components/layout/app-shell";
import { DashboardPage, LIGHT_BUTTON } from "@/components/ui/dashboard";
import { IconClipboardList } from "@/components/layout/icons";
import { canViewPresales, canWritePresales, dealFlags } from "@/lib/presales-pipeline";
import { PresalesHero, PresalesDetails } from "./presales-overview";
import { clientNames } from "@/lib/clients";
import { PresalesNextSteps } from "./presales-next-steps";
import { PresalesHistory } from "./presales-history";
import { PresalesDecisionLog } from "./presales-decision-log";
import { PresalesChecklistRow } from "./presales-checklist-row";
import { loadBenchmarks } from "@/lib/benchmarks";
import { canViewClientPages } from "@/lib/client-summary";
import { guessProjectType } from "@/lib/schedule";
import { EstimateCheck } from "./estimate-check";
import { AddPresalesChecklistItemButton } from "./add-presales-checklist-item-button";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

export default async function PresalesDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUser();
  if (!canViewPresales(user)) redirect("/projects");

  const canWrite = canWritePresales(user);
  // Deal values: with Sees money or Presales & clients (everyone who can edit the deal has them).
  const showValues = can(user, "presales.money");
  const isAdmin = can(user, "templates.reword");

  const [presales, people, usdToBdtRate, clients] = await Promise.all([
    prisma.presalesProject.findUnique({
      where: { id: params.id },
      include: {
        wonProject: { select: { id: true, name: true } },
        sourceProject: { select: { id: true, name: true, deletedAt: true } },
        sourceChangeRequest: { select: { crCode: true, title: true } },
        dealOwnerPerson: { select: { id: true, name: true } },
        checklistItems: { orderBy: { order: "asc" }, include: { ownerPerson: { select: { id: true, name: true } } } },
        decisions: { orderBy: { order: "asc" }, include: { decidedByPerson: { select: { id: true, name: true } } } },
        actionItems: { orderBy: { order: "asc" }, include: { ownerPerson: { select: { id: true, name: true } } } },
        stateChanges: { orderBy: [{ at: "desc" }, { id: "desc" }], include: { changedBy: { select: { name: true } } } },
      },
    }),
    canWrite ? prisma.person.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    getUsdToBdtRate(),
    canWrite ? clientNames() : Promise.resolve([]),
  ]);

  if (!presales || presales.deletedAt) notFound();

  // Only while the deal can still be estimated (roadmap P5.7). One client's record is for those who see client pages.
  const estimates = presales.outcome === "OPEN" ? await loadBenchmarks(canViewClientPages(user) ? presales.clientId : null) : null;

  const checklistItems = presales.checklistItems.map((c) => ({ ...c, ownerPersonName: c.ownerPerson?.name ?? null }));
  const decisions = presales.decisions.map((d) => ({ ...d, decidedByPersonName: d.decidedByPerson?.name ?? null }));
  const actionItems = presales.actionItems.map((a) => ({ ...a, ownerPersonName: a.ownerPerson?.name ?? null }));
  const history = presales.stateChanges.map(({ changedBy, source, ...r }) => ({ ...r, changedByName: changedBy?.name ?? null, backfilled: source === "BACKFILL" }));
  const flags = dealFlags({ ...presales, openActionCount: actionItems.filter((a) => a.status !== "Done").length });

  const checklistDone = checklistItems.filter((c) => c.status === "COMPLETED" || c.status === "NOT_APPLICABLE").length;
  const checklistPct = checklistItems.length ? Math.round((checklistDone / checklistItems.length) * 100) : 0;

  return (
    <AppShell user={user}>
      <DashboardPage width="max-w-none">
        <div className="flex items-center justify-between gap-3 print:hidden">
          <Link href="/presales" prefetch={false} className="rounded text-xs font-semibold text-slate-500 hover:text-brand-700">
            ← Presales pipeline
          </Link>
          <Link href={`/presales/${presales.id}/activity`} prefetch={false} title="Activity log" className={LIGHT_BUTTON}>
            <IconClipboardList className="h-4 w-4" width={16} height={16} />
            Activity
          </Link>
        </div>
        <PresalesHero data={showValues ? presales : { ...presales, estimatedValue: null, valuesHidden: true }} flags={flags} canWrite={canWrite} usdToBdtRate={usdToBdtRate} />

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
          <div className="space-y-6 xl:col-span-3">
            <PresalesNextSteps presalesProjectId={presales.id} items={actionItems} canWrite={canWrite} people={people} />
            <PresalesDecisionLog presalesProjectId={presales.id} items={decisions} canWrite={canWrite} />

            <section className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)]">
              <header className="border-b border-slate-100 px-5 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900">Presales checklist</h2>
                  {checklistItems.length > 0 && (
                    <span className="shrink-0 text-xs font-semibold text-slate-600">
                      {checklistDone}/{checklistItems.length} done
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">The standard playbook for this deal. If won, these carry into the project&apos;s PM Checklist.</p>
                {checklistItems.length > 0 && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-good-500" style={{ width: `${checklistPct}%` }} />
                  </div>
                )}
              </header>
              <div className="space-y-3 p-4">
                {checklistItems.map((c) => (
                  <PresalesChecklistRow key={c.id} presalesProjectId={presales.id} item={c} canWrite={canWrite} isAdmin={isAdmin} people={people} />
                ))}
                {checklistItems.length === 0 && (
                  <p className="text-sm text-slate-400">
                    No playbook steps on this deal yet.{" "}
                    {can(user, "settings.manage") ? (
                      <>
                        Set the standard steps once in{" "}
                        <Link href="/settings/checklist-template" className="font-medium text-brand-600 hover:underline">
                          Settings → Checklist Template
                        </Link>{" "}
                        and every new opportunity gets them.
                      </>
                    ) : canWrite ? (
                      "An Admin can define the standard steps; you can add your own below."
                    ) : (
                      "An Admin can define the standard steps."
                    )}
                  </p>
                )}
                {canWrite && <AddPresalesChecklistItemButton presalesProjectId={presales.id} />}
              </div>
            </section>
          </div>

          <div className="space-y-6 xl:col-span-2">
            <PresalesDetails data={showValues ? presales : { ...presales, estimatedValue: null, valuesHidden: true }} canWrite={canWrite} people={people} usdToBdtRate={usdToBdtRate} clientNames={clients} />
            {estimates && (
              <EstimateCheck
                benchmarks={estimates.benchmarks}
                guessedType={guessProjectType(presales.technology, presales.name, presales.description)}
                client={estimates.client && presales.client ? { name: presales.client, ...estimates.client } : null}
              />
            )}
            <PresalesHistory rows={history} />
          </div>
        </div>
      </DashboardPage>
    </AppShell>
  );
}
