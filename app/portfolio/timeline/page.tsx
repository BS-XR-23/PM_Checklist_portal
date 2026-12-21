import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { PORTFOLIO_PROJECT_INCLUDE, buildPortfolioRow } from "@/lib/portfolio-data";
import { toTimelineProject } from "@/lib/portfolio-timeline-core";
import { PortfolioTabs } from "../portfolio-tabs";
import { TimelineView } from "./timeline-view";

export const dynamic = "force-dynamic";

/** Every active project's dates on one axis (roadmap P3.8). Same audience as the Portfolio. */
export default async function PortfolioTimelinePage() {
  const user = await requireUser();
  if (user.role !== "ADMIN" && user.role !== "TPM" && user.role !== "PROGRAM_MANAGER") redirect("/projects");

  const today = new Date();
  const projects = await prisma.project.findMany({
    where: { deletedAt: null, status: "ACTIVE" },
    orderBy: { name: "asc" },
    include: { ...PORTFOLIO_PROJECT_INCLUDE, releases: { select: { id: true, version: true, name: true, releaseDate: true, deploymentStatus: true } } },
    relationLoadStrategy: "join",
  });
  const rows = projects.map((p) => {
    // Health as on the Overview, so the two tabs can't disagree.
    const { row } = buildPortfolioRow(p, today);
    return toTimelineProject({ ...p, pmName: row.pmName, rag: row.rag, healthReasons: row.healthReasons }, today);
  });

  return (
    <AppShell user={user}>
      <header className="bg-white px-4 pb-1 pt-4 sm:px-6">
        <h1 className="text-2xl font-bold leading-tight text-slate-900">Portfolio</h1>
        <p className="text-sm text-slate-500">When active projects run, and when their milestones and releases fall.</p>
      </header>
      <PortfolioTabs active="Timeline" role={user.role} />
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <TimelineView projects={rows} today={today} />
      </main>
    </AppShell>
  );
}
