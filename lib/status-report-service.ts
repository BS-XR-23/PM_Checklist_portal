import "server-only";
import { moveNewFileToStorage } from "@/lib/file-storage";
import { prisma } from "@/lib/prisma";
import { writeAudit, type CurrentUser } from "@/lib/rbac";
import { getDashboardData } from "@/lib/dashboard-data";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { isMilestoneDone, milestoneDueDate } from "@/lib/milestones";
import { isOpenHighThreat } from "@/lib/risks";
import { isDependencyOverdue } from "@/lib/dependencies";
import { appBaseUrl, isEmailConfigured, sendEmail } from "@/lib/email";
import { statusReportEmail } from "@/lib/email-templates";
import { CADENCE, logAutoOccurrenceSafely } from "@/lib/auto-evidence";
import { getSystemActor } from "@/lib/system-actor";
import { buildStatusReportDocx, defaultPeriod, inPeriod, reportFileName, type StatusReportData } from "@/lib/status-report";
import { UserError } from "@/lib/user-error";

const DAY_MS = 86_400_000;
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const checklistLabel = (type: string) => CHECKLIST_TYPE_BY_KEY[type as ChecklistType]?.label.replace(/ Checklist$/, "") ?? type;

/** Everything the report says, read from the project as it is now. */
export async function buildStatusReportData(projectId: string, start: Date, end: Date, commentary: string | null): Promise<StatusReportData> {
  const today = new Date();
  const horizon = new Date(end.getTime() + 14 * DAY_MS);
  const [dash, pms, items, milestones, sprints, risks, dependencies, actions, crs] = await Promise.all([
    getDashboardData(projectId),
    prisma.projectMembership.findMany({ where: { projectId, accessRole: "PM", user: { isActive: true } }, select: { user: { select: { name: true } } } }),
    prisma.checklistItem.findMany({ where: { projectId, isRecurring: false }, orderBy: [{ type: "asc" }, { order: "asc" }] }),
    prisma.milestone.findMany({ where: { projectId }, orderBy: [{ plannedDate: { sort: "asc", nulls: "last" } }, { order: "asc" }] }),
    prisma.sprint.findMany({ where: { projectId, closedAt: { not: null } }, orderBy: { closedAt: "asc" } }),
    prisma.riskItem.findMany({ where: { projectId }, include: { ownerPerson: { select: { name: true } } } }),
    prisma.dependencyItem.findMany({ where: { projectId, status: { not: "Done" } } }),
    prisma.actionItem.findMany({ where: { projectId, status: { not: "Done" } }, include: { ownerPerson: { select: { name: true } } }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }] }),
    prisma.changeRequest.findMany({ where: { projectId }, orderBy: { crCode: "asc" } }),
  ]);

  const doneInPeriod = items.filter((i) => i.status === "COMPLETED" && inPeriod(i.actualDate, start, end));
  const dueSoon = items.filter((i) => i.status !== "COMPLETED" && i.status !== "NOT_APPLICABLE" && i.plannedDate && i.plannedDate > end && i.plannedDate <= horizon);
  const openMilestones = milestones.filter((m) => !isMilestoneDone(m));

  return {
    version: 1,
    generatedAt: today.toISOString(),
    period: { start: start.toISOString(), end: end.toISOString() },
    project: {
      name: dash.project.name,
      client: dash.project.client,
      pms: pms.map((p) => p.user.name),
      startDate: iso(dash.project.startDate),
      endDate: iso(dash.project.endDate),
      plannedEnd: iso(dash.plannedEnd),
    },
    rag: dash.rag,
    healthReasons: dash.healthReasons,
    progress: {
      overallPct: dash.overallPct,
      deliveryPct: dash.deliveryPct,
      stage: dash.stage.label,
      donePoints: dash.donePoints,
      totalPoints: dash.totalPoints,
      spi: dash.financial.latestSpi,
      effortIndex: dash.financial.effortIndex,
      sprint: dash.currentSprint
        ? {
            state: dash.currentSprint.state,
            name: dash.currentSprint.name,
            startDate: dash.currentSprint.startDate.toISOString(),
            endDate: dash.currentSprint.endDate.toISOString(),
            ...(dash.currentSprint.state === "RUNNING" ? { plannedPoints: dash.currentSprint.plannedPoints, earnedPoints: dash.currentSprint.earnedPoints } : {}),
          }
        : null,
    },
    completed: {
      checklist: doneInPeriod.slice(0, 25).map((i) => ({ text: i.itemText, checklist: checklistLabel(i.type), date: (i.actualDate as Date).toISOString() })),
      milestones: milestones.filter((m) => isMilestoneDone(m) && inPeriod(m.actualDate, start, end)).map((m) => ({ name: m.name, date: (m.actualDate as Date).toISOString() })),
      sprints: sprints.filter((s) => inPeriod(s.closedAt, start, end)).map((s) => ({ name: s.name, earned: s.frozenEarnedPoints ?? 0, planned: s.frozenPlannedPoints ?? 0 })),
    },
    comingUp: {
      milestones: openMilestones.slice(0, 3).map((m) => ({ name: m.name, due: iso(milestoneDueDate(m)) })),
      checklist: dueSoon.slice(0, 15).map((i) => ({ text: i.itemText, checklist: checklistLabel(i.type), due: (i.plannedDate as Date).toISOString() })),
    },
    risks: risks
      .filter((r) => isOpenHighThreat(r) || (r.escalatedAt && r.type !== "Opportunity" && !["Closed", "Mitigated", "Not Pursued"].includes(r.status)))
      .slice(0, 10)
      .map((r) => ({
        type: r.type,
        description: r.description,
        rating: `${r.probability} / ${r.impact}`,
        owner: r.ownerPerson?.name ?? r.owner ?? null,
        mitigation: r.mitigation,
        escalated: !!r.escalatedAt,
      })),
    dependencies: dependencies.filter((d) => isDependencyOverdue(d, today)).map((d) => ({ description: d.description, responsible: d.responsible, expected: iso(d.expectedDate), priority: d.priority })),
    actions: actions.slice(0, 15).map((a) => ({
      description: a.description,
      owner: a.ownerPerson?.name ?? a.owner ?? null,
      due: iso(a.dueDate),
      overdue: !!a.dueDate && a.dueDate.getTime() < new Date(today).setHours(0, 0, 0, 0),
    })),
    changeRequests: crs.filter((c) => inPeriod(c.dateRaised, start, end) || ["Proposed", "In Progress"].includes(c.status)).map((c) => ({ code: c.crCode, title: c.title, status: c.status })),
    commentary: commentary?.trim() || null,
  };
}

/**
 * Builds and stores a report, and logs it as the weekly-report evidence
 * (QMS Q24). Returns the stored row's id.
 */
export async function generateStatusReport(input: {
  projectId: string;
  start: Date;
  end: Date;
  commentary: string | null;
  actor: CurrentUser;
  trigger: "manual" | "schedule";
}): Promise<{ id: string; fileName: string; docx: Buffer; data: StatusReportData }> {
  if (input.end < input.start) throw new UserError("The period ends before it starts.");
  const data = await buildStatusReportData(input.projectId, input.start, input.end, input.commentary);
  const docx = buildStatusReportDocx(data);
  const row = await prisma.statusReport.create({
    data: {
      projectId: input.projectId,
      periodStart: input.start,
      periodEnd: input.end,
      commentary: data.commentary,
      data,
      docx: new Uint8Array(docx),
      trigger: input.trigger,
      createdBy: input.actor.name,
    },
    select: { id: true },
  });
  await moveNewFileToStorage("status-report", row.id);

  await writeAudit({
    actor: input.actor,
    projectId: input.projectId,
    action: "create",
    entityType: "StatusReport",
    entityId: row.id,
    summary: `Generated the status report for ${data.period.start.slice(0, 10)} to ${data.period.end.slice(0, 10)}${input.trigger === "schedule" ? " (weekly schedule)" : ""}`,
  });

  await logAutoOccurrenceSafely({
    projectId: input.projectId,
    qmsRef: CADENCE.weeklyReport,
    date: new Date(),
    link: `${appBaseUrl()}/api/projects/${input.projectId}/reports/${row.id}`,
    notes: `Status report generated (${data.period.start.slice(0, 10)} to ${data.period.end.slice(0, 10)}, health ${data.rag}, SPI ${data.progress.spi?.toFixed(2) ?? "n/a"}).`,
  });

  return { id: row.id, fileName: reportFileName(data.project.name, data.period.end), docx, data };
}

/** Emails a stored report to the project's PMs and the Team members set to get a copy, as an attachment. Returns how many emails went out. */
export async function emailStatusReport(report: { id: string; fileName: string; docx: Buffer; data: StatusReportData }, projectId: string): Promise<number> {
  if (!isEmailConfigured()) return 0;
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const members = await prisma.projectMembership.findMany({
    where: { projectId, user: { isActive: true }, OR: [{ accessRole: "PM" }, { accessRole: { in: ["MEMBER", "TECH_LEAD"] }, statusReportCopy: true }] },
    select: { viaStaffing: true, user: { select: { email: true, person: { select: { engagements: { where: { projectId }, select: { endDate: true } } } } } } },
  });
  // Staffing-plan access only counts while one of their rows here hasn't ended (as in lib/rbac.ts).
  const recipients = members.filter(
    (m) => !m.viaStaffing || (m.user.person?.engagements ?? []).some((e) => !e.endDate || e.endDate >= today)
  );
  let sent = 0;
  for (const r of recipients) {
    const mail = statusReportEmail({ data: report.data, href: `${appBaseUrl()}/projects/${projectId}/reports`, baseUrl: appBaseUrl() });
    const result = await sendEmail({
      to: r.user.email,
      ...mail,
      attachments: [{ filename: report.fileName, content: report.docx, contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }],
    });
    if (result.sent) sent++;
  }
  return sent;
}

/** Weekly job: a report for the last 7 days on every active project with a PM, emailed to its PMs. */
export async function runWeeklyStatusReports(today: Date = new Date()): Promise<string> {
  const projects = await prisma.project.findMany({
    where: { status: "ACTIVE", deletedAt: null, memberships: { some: { accessRole: "PM" } } },
    select: { id: true },
  });
  const { start, end } = defaultPeriod(today);
  const actor = await getSystemActor();
  let generated = 0;
  let emailed = 0;
  for (const p of projects) {
    const report = await generateStatusReport({ projectId: p.id, start, end, commentary: null, actor, trigger: "schedule" });
    generated++;
    emailed += await emailStatusReport(report, p.id);
  }
  return `Generated ${generated} status report(s); emailed ${emailed}.`;
}
