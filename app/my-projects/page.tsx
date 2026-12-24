import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { computeProjectAccess } from "@/lib/rbac-core";
import { formatShortDate } from "@/lib/format";
import { RAG_COLORS, RAG_LABELS } from "@/lib/rag";
import { DELIVERY_MANAGER_ROLE } from "@/lib/staffing-core";
import { PORTFOLIO_PROJECT_INCLUDE, buildPortfolioData } from "@/lib/portfolio-data";
import { AppShell } from "@/components/layout/app-shell";
import { DashboardPage, ICONS, PageHero } from "@/components/ui/dashboard";

export const dynamic = "force-dynamic";

/**
 * "My projects" for a Delivery Manager: every project where their People
 * record fills the Delivery Manager role on the staffing plan now, with the
 * health, next milestone, open risks and unfilled roles of each. No money.
 */
export default async function MyProjectsPage() {
  const user = await requireUser();
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const person = await prisma.person.findUnique({ where: { userId: user.id }, select: { id: true } });

  const projects = person
    ? await prisma.project.findMany({
        where: {
          deletedAt: null,
          engagements: {
            some: { personId: person.id, role: { key: DELIVERY_MANAGER_ROLE }, OR: [{ endDate: null }, { endDate: { gte: today } }] },
          },
        },
        orderBy: { name: "asc" },
        include: PORTFOLIO_PROJECT_INCLUDE,
      })
    : [];
  const { rows } = buildPortfolioData(projects);
  // Portal access comes from the role (Admin/TPM/Management) or a membership,
  // which the staffing plan gives Team member and PM accounts
  // (lib/staffing-access.ts) — not Guest accounts.
  const myMemberships = projects.length
    ? await prisma.projectMembership.findMany({ where: { userId: user.id, projectId: { in: projects.map((p) => p.id) } }, include: { permissions: { select: { module: true, access: true } } } })
    : [];
  const canOpen = new Map(projects.map((p) => [p.id, computeProjectAccess(user, myMemberships.find((m) => m.projectId === p.id) ?? null)]));
  const active = rows.filter((r) => r.status === "ACTIVE");
  const needAttention = active.filter((r) => r.rag !== "GREEN" || r.unfilledRoles.length > 0).length;

  return (
    <AppShell user={user}>
      <DashboardPage width="max-w-6xl">
        <PageHero
          icon={ICONS.folder}
          title="My projects"
          subtitle="The projects you oversee as Delivery Manager (from each project's staffing plan), with their health, next milestone, open risks and unfilled roles."
        />
        {!person ? (
          <p className="text-sm text-slate-500">Your account isn&apos;t linked to anyone in People yet. Ask a Super Admin to link it (Admin › People).</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-500">You aren&apos;t the Delivery Manager on any project right now.</p>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              {active.length} active project{active.length === 1 ? "" : "s"}
              {needAttention > 0 && (
                <>
                  , <span className="font-semibold text-warn-700">{needAttention} need attention</span> (not green, or a role not filled)
                </>
              )}
              .
            </p>
            <div className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2.5 min-w-[200px]">Project</th>
                    <th className="px-3 py-2.5">Health</th>
                    <th className="px-3 py-2.5">Stage</th>
                    <th className="px-3 py-2.5 min-w-[160px]">Next milestone</th>
                    <th className="px-3 py-2.5">Open risks</th>
                    <th className="px-3 py-2.5 min-w-[160px]">Roles not filled</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const rag = RAG_COLORS[r.rag];
                    const overdue = r.nextMilestone && r.nextMilestone.date < today;
                    return (
                      <tr key={r.id} className="border-t border-slate-100 align-top">
                        <td className="px-3 py-2.5">
                          {canOpen.get(r.id) ? (
                            <Link href={`/projects/${r.id}/dashboard`} className="font-medium text-slate-900 hover:underline">
                              {r.name}
                            </Link>
                          ) : (
                            <span className="font-medium text-slate-900" title="You don't have portal access to this project. The staffing plan gives it to Team member and PM accounts; a Super Admin can change your account type on Portal accounts.">
                              {r.name}
                            </span>
                          )}
                          <p className="text-xs text-slate-500">
                            {r.client ?? "No client"}
                            {r.pmName ? ` · PM ${r.pmName}` : ""}
                            {r.status !== "ACTIVE" ? " · archived" : ""}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5" title={r.healthReasons.join(" · ") || undefined}>
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: rag.solid }} />
                            <span style={{ color: rag.ink }} className="font-medium">
                              {RAG_LABELS[r.rag]}
                            </span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{r.stage}</td>
                        <td className="px-3 py-2.5">
                          {r.nextMilestone ? (
                            <>
                              <p className="text-slate-800">{r.nextMilestone.name}</p>
                              <p className={overdue ? "text-xs font-medium text-risk-600" : "text-xs text-slate-500"}>
                                {overdue ? "Overdue since " : ""}
                                {formatShortDate(r.nextMilestone.date)}
                              </p>
                            </>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          {r.openRisks}
                          {r.openHighRisks > 0 && <span className="ml-1 text-xs font-medium text-risk-600">({r.openHighRisks} high)</span>}
                        </td>
                        <td className="px-3 py-2.5">
                          {r.unfilledRoles.length ? <span className="text-warn-700">{r.unfilledRoles.join(", ")}</span> : <span className="text-slate-300">All filled</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </DashboardPage>
    </AppShell>
  );
}
