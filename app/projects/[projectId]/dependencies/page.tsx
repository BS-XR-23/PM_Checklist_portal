import { prisma } from "@/lib/prisma";
import { RegisterImportButton } from "@/components/import/register-import-button";
import { requireModuleAccess } from "@/lib/rbac";
import { IconClock, IconCheckCircle, IconAlertTriangle, IconClipboardList, IconAlertCircle } from "@/components/layout/icons";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { StatTile } from "@/components/ui/stat-tile";
import { sortDependencies, summarizeOverdueDependencies } from "@/lib/dependencies";
import { AddDependencyButton } from "./add-dependency-button";
import { DependencyTable } from "./dependency-table";

export default async function DependenciesPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const access = await requireModuleAccess(params.projectId, "DEPENDENCIES", "READ_LIMITED");
  const canWrite = access === "WRITE";
  // Read Limited hides Notes (docs/USER_GUIDE.md §3) — stripped here, not just hidden in the browser.
  const notesHidden = access === "READ_LIMITED";

  const raw = await prisma.dependencyItem.findMany({
    where: { projectId: params.projectId },
    orderBy: { order: "asc" },
  });
  // Worst first: overdue, then priority, then expected date; received last.
  const rows = sortDependencies(raw).map((d) => (notesHidden ? { ...d, notes: null } : d));
  const overdue = summarizeOverdueDependencies(raw);

  const total = rows.length;
  const doneCount = rows.filter((d) => d.status === "Done").length;
  const dueCount = rows.filter((d) => d.status === "Due").length;
  const blockedCount = rows.filter((d) => d.status === "Blocked").length;
  const pct = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : undefined);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
            Dependency Tracker
            <InfoTooltip text="Due = still waiting. Blocked = stuck on something outside the delivery team's control. Done = received. Anything not received by its expected date shows as overdue; overdue High/Extreme items turn project health At Risk and appear in Reminders." />
          </h2>
          <p className="text-sm text-slate-500">Track items or approvals this project is waiting on from external teams or third parties.</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <a
            href={`/api/projects/${params.projectId}/dependencies/export`}
            className="rounded-xl border border-slate-300 text-slate-700 text-sm font-medium px-4 py-2 hover:bg-slate-50 bg-white"
          >
            Export .xlsx
          </a>
          {canWrite && <RegisterImportButton projectId={params.projectId} register="dependencies" label="dependencies" />}
          {canWrite && <AddDependencyButton projectId={params.projectId} />}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <StatTile label="Total Dependencies" value={String(total)} icon={<IconClipboardList />} iconWrapClass="bg-brand-50 text-brand-600" />
        <StatTile
          label="Overdue"
          value={String(overdue.count)}
          subtitle={overdue.count ? `oldest by ${overdue.oldestDays} day${overdue.oldestDays === 1 ? "" : "s"}` : "none late"}
          valueColor={overdue.count ? "#B91C1C" : undefined}
          icon={<IconAlertCircle />}
          iconWrapClass={overdue.count ? "bg-risk-50 text-risk-600" : "bg-slate-100 text-slate-500"}
        />
        <StatTile
          label="Due"
          value={String(dueCount)}
          subtitle={pct(dueCount)}
          icon={<IconClock />}
          iconWrapClass="bg-warn-50 text-warn-600"
        />
        <StatTile
          label="Blocked"
          value={String(blockedCount)}
          subtitle={pct(blockedCount)}
          valueColor={blockedCount ? "#B91C1C" : undefined}
          icon={<IconAlertTriangle />}
          iconWrapClass={blockedCount ? "bg-risk-50 text-risk-600" : "bg-slate-100 text-slate-500"}
        />
        <StatTile
          label="Done"
          value={String(doneCount)}
          subtitle={pct(doneCount)}
          valueColor={doneCount ? "#047857" : undefined}
          icon={<IconCheckCircle />}
          iconWrapClass="bg-good-50 text-good-600"
        />
      </div>

      <DependencyTable projectId={params.projectId} canWrite={canWrite} notesHidden={notesHidden} rows={rows} />
    </div>
  );
}
