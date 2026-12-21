import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireModuleAccess, requireUser } from "@/lib/rbac";
import { RETRO_FORMATS, RETRO_FORMAT_BY_KEY, canViewRetros, isRetroOpen } from "@/lib/retro";
import { fmtDate } from "@/lib/status-report";
import { PageGuide } from "@/components/ui/page-guide";
import { CreateRetroForm } from "./retros-client";

export const dynamic = "force-dynamic";

export default async function RetrosPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const projectId = params.projectId;
  const [access, user] = await Promise.all([requireModuleAccess(projectId, "DELIVERY", "READ_LIMITED"), requireUser()]);
  if (!canViewRetros(user.role)) notFound();
  const canWrite = access === "WRITE";

  const [retros, sprints] = await Promise.all([
    prisma.retro.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      include: { sprint: { select: { name: true } }, _count: { select: { cards: true } } },
    }),
    prisma.sprint.findMany({ where: { projectId }, orderBy: { startDate: "desc" }, select: { id: true, name: true, startedAt: true, closedAt: true } }),
  ]);
  // Default: the sprint that just closed, else the running one.
  const defaultSprint = sprints.find((s) => s.closedAt) ?? sprints.find((s) => s.startedAt) ?? null;
  const now = new Date();

  return (
    <div className="space-y-6">
      <PageGuide
        id="delivery-retros"
        title="How retros work"
        points={[
          <>Make a retro from a ready-made format, then share its private link with the team. They add cards, vote (3 votes each) and rate the sprint — no login needed, names are optional.</>,
          <>Watch the board fill in live here. Hide off-topic cards, and turn the ones the team wants to act on into action items (they land on the Decisions tab with an owner and due date).</>,
          <>The next retro shows last retro&apos;s action items and whether they&apos;re done.</>,
          <>Closing the retro stops the link, keeps a summary, and logs it as evidence on the PM checklist&apos;s retrospective cadence item.</>,
        ]}
      />

      {canWrite && (
        <CreateRetroForm
          projectId={projectId}
          formats={RETRO_FORMATS}
          sprints={sprints.map((s) => ({ id: s.id, name: s.name }))}
          defaultSprintId={defaultSprint?.id ?? null}
          defaultTitle={defaultSprint ? `${defaultSprint.name} retro` : "Sprint retro"}
        />
      )}

      <section className="rounded-xl border border-slate-200 bg-white">
        <header className="border-b border-slate-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-800">Retros</h2>
        </header>
        {retros.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">No retros yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {retros.map((r) => {
              const state = r.closedAt ? "Closed" : isRetroOpen(r, now) ? "Open" : "Expired";
              return (
                <li key={r.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <div className="min-w-0">
                    <Link href={`/projects/${projectId}/delivery/retros/${r.id}`} className="text-sm font-medium text-slate-900 hover:underline">
                      {r.title}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {RETRO_FORMAT_BY_KEY[r.format]?.label ?? r.format}
                      {r.sprint ? ` · ${r.sprint.name}` : ""} · {r._count.cards} card{r._count.cards === 1 ? "" : "s"} · made {fmtDate(r.createdAt.toISOString())} by {r.createdBy}
                    </p>
                  </div>
                  <span
                    className={
                      state === "Open"
                        ? "rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"
                        : "rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
                    }
                  >
                    {state}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
