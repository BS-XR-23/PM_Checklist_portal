import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireProjectAccess } from "@/lib/rbac";
import { reportRights, seesProjectMoney } from "@/lib/report-guard";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { defaultPeriod, fmtDate, ragText, type StatusReportData } from "@/lib/status-report";
import { toDateInputValue } from "@/lib/format";
import { isEmailConfigured } from "@/lib/email";
import { PageGuide } from "@/components/ui/page-guide";
import { RAG_COLORS } from "@/lib/rag";
import { GenerateReportForm, DeleteReportButton } from "./reports-client";
import { ClosingPanel } from "./closing-panel";
import { FollowOnLeads } from "./follow-on-leads";
import { canViewPresales } from "@/lib/presales-pipeline";
import { canStartLeadFrom } from "@/lib/presales-lead-source-server";
import { closingGaps } from "@/lib/closing-report";
import { buildClosingReportData } from "@/lib/closing-report-service";
import { CpiReportButton, DeleteProjectReportButton, SprintReportForm, UatReportForm, type SprintOption } from "./project-reports-client";
import { ReportTabs } from "./report-tabs";
import { ReportCard } from "./report-card";
import { LessonsCard } from "./lessons-card";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

export default async function ReportsPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const projectId = params.projectId;
  const user = await requireProjectAccess(projectId);
  const [{ canView, canGenerate }, closingDownload] = await Promise.all([reportRights(user, projectId), seesProjectMoney(projectId)]);
  // The experimental AI draft of the sprint report note: Super Admin and the project's PM.
  const [aiDraft, aiUatDraft] = canGenerate
    ? await Promise.all([aiAssistantAllowed(user, projectId), aiAssistantAllowed(user, projectId, "UAT")])
    : [false, false];
  if (!canView) notFound();

  const [reports, closure, closingReports, closingData, projectReports, sprints, releases, project, lessons] = await Promise.all([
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
    prisma.projectReport.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      take: 150,
      select: { id: true, kind: true, title: true, trigger: true, createdBy: true, createdAt: true },
    }),
    prisma.sprint.findMany({ where: { projectId }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }], select: { id: true, name: true, startedAt: true, closedAt: true } }),
    prisma.release.findMany({ where: { projectId }, orderBy: [{ releaseDate: "desc" }, { createdAt: "desc" }], select: { id: true, version: true, name: true } }),
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, client: true } }),
    prisma.lesson.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, select: { id: true, text: true, tags: true, internal: true, createdBy: true } }),
  ]);
  // Presales leads from this project or its CRs (roadmap P2.5). Everyone who sees Reports may see presales; checked anyway.
  const [followOnLeads, canStartLead] = await Promise.all([
    canViewPresales(user)
      ? prisma.presalesProject.findMany({
          where: { sourceProjectId: projectId, deletedAt: null },
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, stage: true, outcome: true, sourceChangeRequest: { select: { crCode: true } } },
        })
      : Promise.resolve([]),
    canStartLeadFrom(user, projectId),
  ]);
  // Who the AI-drafted client emails are from and to (only for those who see the drafts).
  const emailCtx = aiDraft || aiUatDraft ? { projectName: project.name, client: project.client, sender: user.name } : null;
  const sprintOptions: SprintOption[] = sprints.map((s) => ({ id: s.id, name: s.name, state: s.closedAt ? "Closed" : s.startedAt ? "Open" : "Draft" }));
  // The report a PM most likely wants: the latest closed sprint, else the running one.
  const defaultSprintId = (sprintOptions.find((s) => s.state === "Closed") ?? sprintOptions.find((s) => s.state === "Open") ?? sprintOptions[0])?.id ?? "";
  const ofKind = (kind: string) => projectReports.filter((r) => r.kind === kind);
  const historyOf = (kind: string, download?: string) =>
    ofKind(kind).length ? <ProjectReportTable projectId={projectId} canGenerate={canGenerate} reports={ofKind(kind)} download={download} /> : null;
  const period = defaultPeriod(new Date());
  const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][Number(process.env.STATUS_REPORT_WEEKDAY ?? 4)] ?? "Thursday";
  const time = process.env.STATUS_REPORT_TIME || "17:00";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageGuide
        id="project-reports"
        title="How reports work"
        points={[
          <>Every report is built from what&apos;s already in the portal and kept here with its history. Read each one through before you send it: nothing goes to the client from here.</>,
          <>The status report covers a period: health, progress, SPI, what was completed and what&apos;s next, key risks, dependencies, action items and change requests. Each {weekday} at {time} the portal makes one for the last 7 days and emails it to the project&apos;s PMs (when email and the scheduler are on).</>,
          <>The sprint report reviews one sprint (goal, completed and carried-over work, velocity, client feedback) and sets out the next sprint&apos;s plan. The portal makes one when a sprint closes; make it again to add the client&apos;s feedback or your note.</>,
          <>The UAT report gives the cases run and the pass rate, defects by severity, open blockers and sign-off, for one release or all of them, with your note on blockers and risks.</>,
          <>Status, sprint and UAT reports carry no money figures. The CPI report (Excel) is internal: hours, effort and the cost and schedule indices per sprint.</>,
        ]}
      />

      <ReportTabs
        tabs={[
          { key: "status", label: "Status", count: reports.length },
          { key: "sprint", label: "Sprint", count: ofKind("SPRINT").length },
          { key: "uat", label: "UAT", count: ofKind("UAT").length },
          { key: "cpi", label: "CPI", count: ofKind("CPI").length },
          { key: "closing", label: "Closing", count: closingReports.length },
        ]}
        panels={{
          status: (
            <ReportCard
              title="Status reports"
              note={`For the client: health, progress, SPI, risks and what's next over a period. One is also made each ${weekday} at ${time} for the last 7 days.`}
              form={
                canGenerate && (
                  <GenerateReportForm
                    projectId={projectId}
                    defaultStart={toDateInputValue(period.start) ?? ""}
                    defaultEnd={toDateInputValue(period.end) ?? ""}
                    emailOn={isEmailConfigured()}
                  />
                )
              }
              history={
                reports.length === 0 ? null : (
                  <table className="mt-2 w-full text-sm">
                    <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-2 font-medium">Period</th>
                        <th className="px-3 py-2 font-medium">Health</th>
                        <th className="px-3 py-2 font-medium">SPI</th>
                        <th className="px-3 py-2 font-medium">Made</th>
                        <th className="px-5 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {reports.map((r) => {
                        const data = r.data as unknown as StatusReportData;
                        const rag = RAG_COLORS[data.rag] ?? RAG_COLORS.NONE;
                        return (
                          <tr key={r.id} className="border-t border-slate-100">
                            <td className="px-5 py-2.5 text-slate-800">
                              {fmtDate(r.periodStart.toISOString())} – {fmtDate(r.periodEnd.toISOString())}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ backgroundColor: rag.bg, color: rag.text }}>
                                {ragText(data.rag)}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">{data.progress.spi == null ? "—" : data.progress.spi.toFixed(2)}</td>
                            <td className="px-3 py-2.5 text-slate-500">
                              {fmtDate(r.createdAt.toISOString())} by {r.trigger === "schedule" ? "the weekly schedule" : r.createdBy}
                            </td>
                            <td className="px-5 py-2.5 text-right whitespace-nowrap">
                              <a href={`/api/projects/${projectId}/reports/${r.id}`} className="text-sm font-medium text-brand-700 hover:underline">
                                Download .docx
                              </a>
                              {canGenerate && <DeleteReportButton reportId={r.id} />}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )
              }
            />
          ),
          sprint: (
            <ReportCard
              title="Sprint reports"
              note="For the client and the team: one sprint's review and the next sprint's plan. The portal makes one when a sprint closes; make it again to add feedback or your note."
              form={
                canGenerate &&
                (sprintOptions.length > 0 ? (
                  <SprintReportForm projectId={projectId} sprints={sprintOptions} defaultSprintId={defaultSprintId} aiDraft={aiDraft} emailCtx={emailCtx} />
                ) : (
                  <p className="text-sm text-slate-500">Add a sprint on Delivery → Sprints first.</p>
                ))
              }
              history={historyOf("SPRINT")}
            />
          ),
          uat: (
            <ReportCard
              title="UAT reports"
              note="For the client and the team: cases run, pass rate, defects, open blockers and sign-off, for one release or all."
              form={
                canGenerate && (
                  <UatReportForm
                    projectId={projectId}
                    releases={releases.map((r) => ({ id: r.id, label: r.name && r.name !== r.version ? `${r.version} — ${r.name}` : r.version }))}
                    aiDraft={aiUatDraft}
                    emailCtx={emailCtx}
                  />
                )
              }
              history={historyOf("UAT")}
            />
          ),
          cpi: (
            <ReportCard
              title="CPI reports"
              note={`Internal only (Excel): hours, effort and the cost and schedule indices, one block per sprint, newest first.${
                can(user, "rates.competency") ? " Your copy includes the competency multipliers." : " Competency multipliers appear only in a Super Admin's copy."
              }`}
              form={canGenerate && <CpiReportButton projectId={projectId} />}
              history={historyOf("CPI", "Download .xlsx")}
            />
          ),
          closing: (
            <div className="space-y-4">
              <LessonsCard projectId={projectId} canWrite={canGenerate} lessons={lessons} />
              <ClosingPanel
                projectId={projectId}
                canWrite={canGenerate}
                canDownload={closingDownload}
                closure={{
                  summary: closure?.summary ?? "",
                  satisfaction: closure?.satisfaction ?? "",
                  certificateLink: closure?.certificateLink ?? "",
                }}
                reports={closingReports.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), createdBy: r.createdBy, sentAt: r.sentAt?.toISOString() ?? null, sentBy: r.sentBy }))}
                gaps={closingData ? closingGaps(closingData) : []}
              />
              <FollowOnLeads
                projectId={projectId}
                canStartLead={canStartLead}
                leads={followOnLeads.map((d) => ({ id: d.id, name: d.name, stage: d.stage, outcome: d.outcome, crCode: d.sourceChangeRequest?.crCode ?? null }))}
              />
            </div>
          ),
        }}
      />
    </div>
  );
}

function ProjectReportTable({
  projectId,
  canGenerate,
  reports,
  download = "Download .docx",
}: {
  projectId: string;
  canGenerate: boolean;
  reports: { id: string; title: string; trigger: string; createdBy: string; createdAt: Date }[];
  download?: string;
}) {
  return (
    <table className="mt-2 w-full text-sm">
      <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        <tr>
          <th className="px-5 py-2 font-medium">Covers</th>
          <th className="px-3 py-2 font-medium">Made</th>
          <th className="px-5 py-2" />
        </tr>
      </thead>
      <tbody>
        {reports.map((r) => (
          <tr key={r.id} className="border-t border-slate-100">
            <td className="px-5 py-2.5 text-slate-800">{r.title}</td>
            <td className="px-3 py-2.5 text-slate-500">
              {fmtDate(r.createdAt.toISOString())} by {r.trigger === "sprint-close" ? "the portal when the sprint closed" : r.createdBy}
            </td>
            <td className="px-5 py-2.5 text-right whitespace-nowrap">
              <a href={`/api/projects/${projectId}/project-reports/${r.id}`} className="text-sm font-medium text-brand-700 hover:underline">
                {download}
              </a>
              {canGenerate && <DeleteProjectReportButton reportId={r.id} />}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
