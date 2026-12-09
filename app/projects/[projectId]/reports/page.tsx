import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, requireProjectAccess } from "@/lib/rbac";
import { canGenerateReports, canViewReports } from "@/lib/report-access";
import { defaultPeriod, fmtDate, ragText, type StatusReportData } from "@/lib/status-report";
import { toDateInputValue } from "@/lib/format";
import { isEmailConfigured } from "@/lib/email";
import { PageGuide } from "@/components/ui/page-guide";
import { RAG_COLORS } from "@/lib/rag";
import { GenerateReportForm, DeleteReportButton } from "./reports-client";
import { ClosingPanel } from "./closing-panel";
import { closingGaps } from "@/lib/closing-report";
import { buildClosingReportData } from "@/lib/closing-report-service";

export const dynamic = "force-dynamic";

export default async function ReportsPage({ params }: { params: { projectId: string } }) {
  const projectId = params.projectId;
  const user = await requireProjectAccess(projectId);
  if (!canViewReports(user.role)) notFound();
  const canGenerate = canGenerateReports(user.role, await getModuleAccess(projectId, "PM_CHECKLIST"));

  const [reports, closure, closingReports, closingData] = await Promise.all([
    prisma.statusReport.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, periodStart: true, periodEnd: true, trigger: true, createdBy: true, createdAt: true, data: true },
    }),
    prisma.projectClosure.findUnique({ where: { projectId } }),
    prisma.closingReport.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, createdBy: true, sentAt: true, sentBy: true } }),
    // Only to list what's missing before sending; cheap enough to do on view.
    canGenerate ? buildClosingReportData(projectId) : Promise.resolve(null),
  ]);
  const period = defaultPeriod(new Date());
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][Number(process.env.STATUS_REPORT_WEEKDAY ?? 4)] ?? "Thursday";
  const time = process.env.STATUS_REPORT_TIME || "17:00";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageGuide
        id="project-reports"
        title="How status reports work"
        points={[
          <>A status report is a Word document built from what&apos;s already in the portal: health, progress, SPI, what was completed in the period, what&apos;s coming up, key risks, overdue dependencies, open action items and change requests.</>,
          <>It carries no money figures and no internal notes, so you can send it to the client after a read-through.</>,
          <>Each {weekday} at {time} the portal makes one for the last 7 days and emails it to the project&apos;s PMs (when email and the scheduler are on).</>,
          <>Every report is logged as evidence on the &quot;weekly status report&quot; cadence item of the PM checklist.</>,
        ]}
      />

      {canGenerate && (
        <GenerateReportForm projectId={projectId} defaultStart={toDateInputValue(period.start) ?? ""} defaultEnd={toDateInputValue(period.end) ?? ""} emailOn={isEmailConfigured()} />
      )}

      <section className="rounded-xl border border-slate-200 bg-white">
        <header className="border-b border-slate-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-800">Reports</h2>
        </header>
        {reports.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">No reports yet.{canGenerate ? " Make the first one above." : ""}</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-2 font-medium">Period</th>
                <th className="px-3 py-2 font-medium">Health</th>
                <th className="px-3 py-2 font-medium">SPI</th>
                <th className="px-3 py-2 font-medium">Made</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => {
                const data = r.data as unknown as StatusReportData;
                const rag = RAG_COLORS[data.rag] ?? RAG_COLORS.NONE;
                return (
                  <tr key={r.id} className="border-t border-slate-100">
                    <td className="px-5 py-2 text-slate-800">
                      {fmtDate(r.periodStart.toISOString())} – {fmtDate(r.periodEnd.toISOString())}
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: rag.bg, color: rag.text }}>
                        {ragText(data.rag)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{data.progress.spi == null ? "—" : data.progress.spi.toFixed(2)}</td>
                    <td className="px-3 py-2 text-slate-500">
                      {fmtDate(r.createdAt.toISOString())} by {r.trigger === "schedule" ? "the weekly schedule" : r.createdBy}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <a href={`/api/projects/${projectId}/reports/${r.id}`} className="text-sm font-medium text-blue-700 hover:underline">
                        Download .docx
                      </a>
                      {canGenerate && <DeleteReportButton reportId={r.id} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <ClosingPanel
        projectId={projectId}
        canWrite={canGenerate}
        closure={{
          summary: closure?.summary ?? "",
          lessonsLearned: closure?.lessonsLearned ?? "",
          satisfaction: closure?.satisfaction ?? "",
          certificateLink: closure?.certificateLink ?? "",
        }}
        reports={closingReports.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), createdBy: r.createdBy, sentAt: r.sentAt?.toISOString() ?? null, sentBy: r.sentBy }))}
        gaps={closingData ? closingGaps(closingData) : []}
      />
    </div>
  );
}
