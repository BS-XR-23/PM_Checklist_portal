import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { isCurrentlyActive } from "@/lib/overload";
import { formatDate } from "@/lib/format";
import { AppShell } from "@/components/layout/app-shell";
import { DashboardPage, ICONS, PageHero } from "@/components/ui/dashboard";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

export default async function MyEngagementPage() {
  const user = await requireUser();
  // Management (Program Manager) is deliberately excluded — a portfolio-wide
  // read role, not meant to be chasing its own personal staffing here.
  if (!can(user, "engagement.view")) redirect("/projects");

  // Resolved by linked Person, not ProjectMembership — a resourcing-only
  // person (typically LIMITED) may have no membership row at all, and this
  // page must never leak anyone else's engagement regardless of role.
  const person = await prisma.person.findUnique({
    where: { userId: user.id },
    include: {
      engagements: { where: { project: { deletedAt: null } }, include: { project: true, role: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
    },
  });

  const current = (person?.engagements ?? []).filter((e) => isCurrentlyActive(e)).length;

  return (
    <AppShell user={user}>
      <DashboardPage width="max-w-3xl">
        <PageHero icon={ICONS.idCard} title="My Engagement" subtitle="The projects you're assigned to, your role on each, and the dates — nothing else." />
        {!person ? (
          <p className="text-sm text-slate-500">
            Your account isn&apos;t linked to a Person record yet — ask an Admin to link it (Admin &gt; People) to see
            your engagement here.
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              On <span className="font-semibold text-slate-900">{current}</span> project{current === 1 ? "" : "s"} right now.
            </p>

            <div className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2 font-medium">Project</th>
                    <th className="px-3 py-2 font-medium">Role</th>
                    <th className="px-3 py-2 font-medium">Dates</th>
                  </tr>
                </thead>
                <tbody>
                  {(person.engagements ?? []).map((e) => (
                    <tr key={e.id} className="border-b border-slate-50 last:border-0">
                      <td className="px-3 py-2 text-slate-800 font-medium">{e.project.name}</td>
                      <td className="px-3 py-2 text-slate-600">{e.role?.name ?? e.roleOnProject}</td>
                      <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                        {e.startDate || e.endDate ? `${e.startDate ? formatDate(e.startDate) : "…"} – ${e.endDate ? formatDate(e.endDate) : "ongoing"}` : "No dates"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(person.engagements ?? []).length === 0 && (
                <p className="text-sm text-slate-400 p-4">You&apos;re not currently assigned to any project.</p>
              )}
            </div>
          </>
        )}
      </DashboardPage>
    </AppShell>
  );
}
