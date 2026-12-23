import "server-only";
import { Prisma } from "@prisma/client";
import { moveNewFileToStorage } from "@/lib/file-storage";
import { prisma } from "@/lib/prisma";
import { writeAudit, type CurrentUser } from "@/lib/rbac";
import { getDashboardData } from "@/lib/dashboard-data";
import { loadQmsReport } from "@/lib/qms-data";
import { isMilestoneDone, milestoneDueDate } from "@/lib/milestones";
import { isCrAgreed, isRiskOpen } from "@/lib/risks";
import { appBaseUrl } from "@/lib/email";
import { normalizeLink } from "@/lib/checklist";
import { LESSON_TAG_LABELS, isLessonTag } from "@/lib/lessons-core";
import { buildClosingReportDocx, scheduleVarianceDays, type ClosingReportData } from "@/lib/closing-report";
import { UserError } from "@/lib/user-error";

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const latest = (dates: (Date | null | undefined)[]) => dates.filter((d): d is Date => !!d).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
const earliest = (dates: (Date | null | undefined)[]) => dates.filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;

/** The closing report's content, from the whole project as it stands. */
export async function buildClosingReportData(projectId: string): Promise<ClosingReportData> {
  const [dash, project, pms, wbs, crs, milestones, sprints, releases, cases, defects, risks, engagements, closingItems, closure, qms, lessons] = await Promise.all([
    getDashboardData(projectId),
    prisma.project.findUniqueOrThrow({ where: { id: projectId } }),
    prisma.projectMembership.findMany({ where: { projectId, accessRole: "PM" }, select: { user: { select: { name: true } } } }),
    prisma.wbsTask.findMany({ where: { projectId }, select: { storyPoints: true, pctComplete: true } }),
    prisma.changeRequest.findMany({ where: { projectId }, select: { status: true, billableManDays: true } }),
    prisma.milestone.findMany({ where: { projectId }, include: { payment: true }, orderBy: [{ plannedDate: { sort: "asc", nulls: "last" } }, { order: "asc" }] }),
    prisma.sprint.findMany({ where: { projectId }, select: { startedAt: true, closedAt: true } }),
    prisma.release.findMany({ where: { projectId }, orderBy: [{ releaseDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] }),
    prisma.uatCase.findMany({ where: { projectId }, select: { status: true } }),
    prisma.uatDefect.findMany({ where: { projectId }, select: { status: true, severity: true } }),
    prisma.riskItem.findMany({ where: { projectId }, select: { type: true, description: true, status: true } }),
    prisma.projectEngagement.findMany({
      where: { projectId, personId: { not: null } },
      include: { person: { select: { name: true, title: true } }, role: { select: { name: true, order: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.checklistItem.findMany({ where: { projectId, type: "PM", stage: "Closing", isRecurring: false }, orderBy: { order: "asc" } }),
    prisma.projectClosure.findUnique({ where: { projectId } }),
    loadQmsReport(projectId),
    prisma.lesson.findMany({ where: { projectId }, orderBy: { createdAt: "asc" }, select: { text: true, tags: true, internal: true } }),
  ]);

  const actualStart = earliest(sprints.map((s) => s.startedAt)) ?? project.startDate;
  const actualEnd = latest([...milestones.map((m) => m.actualDate), ...sprints.map((s) => s.closedAt)]);
  const agreedCrs = crs.filter((c) => isCrAgreed(c.status));
  const openDefect = (s: string) => s !== "Closed" && s !== "Rejected";
  const threats = risks.filter((r) => r.type !== "Opportunity");
  // One line per person, listing every role they filled (staffing plan rows).
  const teamByPerson = new Map<string, { name: string; roles: string[]; title: string | null }>();
  for (const e of engagements) {
    if (!e.personId || !e.person) continue;
    const entry = teamByPerson.get(e.personId) ?? { name: e.person.name, roles: [], title: e.person.title };
    const role = e.role?.name ?? e.roleOnProject;
    if (role && !entry.roles.includes(role)) entry.roles.push(role);
    teamByPerson.set(e.personId, entry);
  }
  const team = Array.from(teamByPerson.values()).map((t) => ({ name: t.name, role: t.roles.length ? t.roles.join(", ") : t.title }));
  const contractValue = dash.financial.contractValue;

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    project: {
      name: project.name,
      client: project.client,
      pms: pms.map((p) => p.user.name),
      projectType: project.projectType,
      practiceArea: project.practiceArea,
      technology: project.technology,
    },
    schedule: {
      plannedStart: iso(project.startDate),
      plannedEnd: iso(project.endDate ?? dash.plannedEnd),
      actualStart: iso(actualStart),
      actualEnd: iso(actualEnd),
      varianceDays: scheduleVarianceDays(project.endDate ?? dash.plannedEnd, actualEnd),
    },
    scope: {
      tasks: wbs.length,
      tasksDone: wbs.filter((t) => t.pctComplete >= 1).length,
      plannedPoints: dash.totalPoints,
      deliveredPoints: dash.donePoints,
      crsApproved: agreedCrs.length,
      crManDays: agreedCrs.reduce((s, c) => s + (c.billableManDays ?? 0), 0),
    },
    milestones: milestones.map((m) => ({
      name: m.name,
      planned: iso(milestoneDueDate(m)),
      actual: iso(m.actualDate),
      status: isMilestoneDone(m) ? "COMPLETED" : m.status,
      signoff: m.payment?.clientSignoff ?? null,
      paymentPct: m.payment ? m.payment.paymentPct : null,
      invoice: m.payment?.invoiceStatus ?? null,
    })),
    money: {
      currency: "USD",
      contractValue,
      invoiced: dash.financial.invoicedAmount,
      collected: dash.financial.paidAmount,
      outstanding: Math.max(0, contractValue - dash.financial.paidAmount - dash.financial.invoicedAmount),
    },
    delivery: { sprints: sprints.filter((s) => s.closedAt).length, finalSpi: dash.financial.latestSpi, effortIndex: dash.financial.effortIndex, rag: dash.rag },
    releases: releases.map((r) => ({ version: r.version, name: r.name, type: r.type, date: iso(r.releaseDate), deployment: r.deploymentStatus, uatSignoff: r.uatSignoffStatus })),
    uat: {
      cases: cases.length,
      passed: cases.filter((c) => c.status === "PASSED").length,
      failed: cases.filter((c) => c.status === "FAILED").length,
      notRun: cases.filter((c) => c.status === "NOT_STARTED" || c.status === "IN_PROGRESS" || c.status === "BLOCKED").length,
      defects: defects.length,
      openDefects: defects.filter((d) => openDefect(d.status)).length,
      criticalDefects: defects.filter((d) => openDefect(d.status) && d.severity === "Critical").length,
    },
    risks: {
      raised: threats.length,
      realised: threats.filter((r) => r.type === "Issue" || r.status === "Realized").map((r) => ({ type: r.type, description: r.description, status: r.status })),
      stillOpen: threats.filter((r) => isRiskOpen(r.status)).length,
    },
    team,
    qms: { total: qms.summary.total, done: qms.summary.done, pct: qms.summary.pct, evidenceMissing: qms.summary.evidenceMissing },
    closingChecklist: closingItems.map((i) => ({ text: i.itemText, status: i.status, date: iso(i.actualDate) })),
    lessons: lessons.filter((l) => !l.internal).map((l) => ({ text: l.text, tags: l.tags.filter(isLessonTag).map((t) => LESSON_TAG_LABELS[t]).join(", ") })),
    internalLessons: lessons.filter((l) => l.internal).length,
    closure: {
      summary: closure?.summary ?? null,
      satisfaction: closure?.satisfaction ?? null,
      certificateLink: closure?.certificateLink ?? null,
    },
  };
}

export function closingReportUrl(projectId: string, reportId: string): string {
  return `${appBaseUrl()}/api/projects/${projectId}/closing-reports/${reportId}`;
}

/** The PM checklist item a closing artefact belongs to, by its QMS reference. */
function closingItem(projectId: string, qmsRef: string) {
  return prisma.checklistItem.findFirst({ where: { projectId, type: "PM", isRecurring: false, qmsRefs: { has: qmsRef } }, orderBy: { order: "asc" } });
}

/**
 * Builds and stores the closing report, and files it on "Send the Project
 * Closure Report" (QMS Q41): the item links to this report and moves to In
 * progress until the PM marks it sent.
 */
export async function generateClosingReport(projectId: string, actor: CurrentUser): Promise<{ id: string }> {
  const data = await buildClosingReportData(projectId);
  const row = await prisma.closingReport.create({
    data: { projectId, data: data as unknown as Prisma.InputJsonValue, docx: new Uint8Array(buildClosingReportDocx(data)), createdBy: actor.name },
    select: { id: true },
  });
  await moveNewFileToStorage("closing-report", row.id);
  const item = await closingItem(projectId, "Q41");
  if (item && item.status !== "COMPLETED") {
    await prisma.checklistItem.update({
      where: { id: item.id },
      data: { link: closingReportUrl(projectId, row.id), status: item.status === "NOT_STARTED" ? "IN_PROGRESS" : item.status },
    });
  }
  await writeAudit({ actor, projectId, action: "create", entityType: "ClosingReport", entityId: row.id, summary: "Generated the project closing report" });
  return row;
}

/** The PM sent it: the report is stamped and the Q41 checklist item completes with it as evidence. */
export async function markClosingReportSent(reportId: string, actor: CurrentUser): Promise<void> {
  const report = await prisma.closingReport.findUniqueOrThrow({ where: { id: reportId }, select: { id: true, projectId: true, sentAt: true } });
  if (report.sentAt) throw new UserError("This report is already marked as sent.");
  const now = new Date();
  await prisma.closingReport.update({ where: { id: reportId }, data: { sentAt: now, sentBy: actor.name } });
  const item = await closingItem(report.projectId, "Q41");
  if (item) {
    await prisma.checklistItem.update({
      where: { id: item.id },
      data: { status: "COMPLETED", actualDate: new Date(new Date(now).setHours(0, 0, 0, 0)), link: closingReportUrl(report.projectId, reportId), autoRule: null, autoSnapshot: Prisma.DbNull },
    });
  }
  await writeAudit({ actor, projectId: report.projectId, action: "update", entityType: "ClosingReport", entityId: reportId, summary: "Marked the closing report as sent to the client" });
}

/**
 * Saves the closure form. A completion certificate link also completes
 * "Obtain the formal completion certificate" (QMS Q43) with it as evidence,
 * if nobody has completed that item yet.
 */
export async function saveProjectClosure(
  projectId: string,
  input: { summary: string; satisfaction: string; certificateLink: string },
  actor: CurrentUser
): Promise<{ certificateFiled: boolean }> {
  const clip = (s: string, n: number) => s.trim().slice(0, n) || null;
  const certificateLink = normalizeLink(input.certificateLink);
  const data = {
    summary: clip(input.summary, 8000),
    satisfaction: clip(input.satisfaction, 2000),
    certificateLink,
    updatedBy: actor.name,
  };
  await prisma.projectClosure.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });

  let certificateFiled = false;
  if (certificateLink) {
    const item = await closingItem(projectId, "Q43");
    if (item && item.status !== "COMPLETED" && item.status !== "NOT_APPLICABLE") {
      await prisma.checklistItem.update({
        where: { id: item.id },
        data: { status: "COMPLETED", actualDate: new Date(new Date().setHours(0, 0, 0, 0)), link: certificateLink },
      });
      certificateFiled = true;
    }
  }
  await writeAudit({ actor, projectId, action: "update", entityType: "ProjectClosure", summary: `Updated the closure form${certificateFiled ? " and filed the completion certificate on the checklist" : ""}` });
  return { certificateFiled };
}
