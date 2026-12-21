"use server";

import { revalidatePath } from "next/cache";
import { removeObjects } from "@/lib/file-storage";
import { prisma } from "@/lib/prisma";
import { requireProjectAccess, writeAudit } from "@/lib/rbac";
import { parseDateInput } from "@/lib/format";
import { reportRights } from "@/lib/report-guard";
import { buildSprintReportData, buildUatReportData, generateProjectReport, KIND_LABEL, type ProjectReportKind } from "@/lib/project-reports";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { toSprintNoteFacts, type SprintNoteFacts } from "@/lib/sprint-note-ai";
import { toUatNoteFacts, type UatNoteFacts } from "@/lib/uat-note-ai";
import { emailStatusReport, generateStatusReport } from "@/lib/status-report-service";
import { generateClosingReport, markClosingReportSent, saveProjectClosure } from "@/lib/closing-report-service";
import { UserError } from "@/lib/user-error";

async function requireGenerator(projectId: string) {
  const user = await requireProjectAccess(projectId);
  if (!(await reportRights(user, projectId)).canGenerate) throw new UserError("Only the project's PM or a Super Admin can make reports.");
  return user;
}

export async function generateStatusReportAction(
  projectId: string,
  input: { start: string; end: string; commentary: string; email: boolean }
): Promise<{ id: string; emailed: number }> {
  const user = await requireGenerator(projectId);
  const start = parseDateInput(input.start);
  const end = parseDateInput(input.end);
  if (!start || !end) throw new UserError("Choose the period's start and end dates.");
  if (input.commentary.length > 5000) throw new UserError("Keep the commentary under 5,000 characters.");
  const report = await generateStatusReport({ projectId, start, end, commentary: input.commentary, actor: user, trigger: "manual" });
  const emailed = input.email ? await emailStatusReport(report, projectId) : 0;
  revalidatePath(`/projects/${projectId}/reports`);
  return { id: report.id, emailed };
}

export async function deleteStatusReport(reportId: string) {
  const report = await prisma.statusReport.findUniqueOrThrow({ where: { id: reportId }, select: { id: true, projectId: true, periodEnd: true, storageKey: true } });
  const user = await requireGenerator(report.projectId);
  await prisma.statusReport.delete({ where: { id: reportId } });
  await removeObjects([report.storageKey]);
  await writeAudit({
    actor: user,
    projectId: report.projectId,
    action: "delete",
    entityType: "StatusReport",
    entityId: reportId,
    summary: `Deleted the status report ending ${report.periodEnd.toISOString().slice(0, 10)}`,
  });
  revalidatePath(`/projects/${report.projectId}/reports`);
}

// --- Project closing report (Phase 3) ---

export async function saveClosureForm(projectId: string, input: { summary: string; satisfaction: string; certificateLink: string }) {
  const user = await requireGenerator(projectId);
  const r = await saveProjectClosure(projectId, input, user);
  revalidatePath(`/projects/${projectId}/reports`);
  revalidatePath(`/projects/${projectId}/checklist/pm`);
  return r;
}

export async function generateClosingReportAction(projectId: string): Promise<{ id: string }> {
  const user = await requireGenerator(projectId);
  const r = await generateClosingReport(projectId, user);
  revalidatePath(`/projects/${projectId}/reports`);
  revalidatePath(`/projects/${projectId}/checklist/pm`);
  return r;
}

export async function markClosingReportSentAction(reportId: string) {
  const report = await prisma.closingReport.findUniqueOrThrow({ where: { id: reportId }, select: { projectId: true } });
  const user = await requireGenerator(report.projectId);
  await markClosingReportSent(reportId, user);
  revalidatePath(`/projects/${report.projectId}/reports`);
  revalidatePath(`/projects/${report.projectId}/checklist/pm`);
}

export async function deleteClosingReport(reportId: string) {
  const report = await prisma.closingReport.findUniqueOrThrow({ where: { id: reportId }, select: { projectId: true, sentAt: true, storageKey: true } });
  const user = await requireGenerator(report.projectId);
  if (report.sentAt) throw new UserError("A report that was sent is kept as the record.");
  await prisma.closingReport.delete({ where: { id: reportId } });
  await removeObjects([report.storageKey]);
  await writeAudit({ actor: user, projectId: report.projectId, action: "delete", entityType: "ClosingReport", entityId: reportId, summary: "Deleted a draft closing report" });
  revalidatePath(`/projects/${report.projectId}/reports`);
}

// --- Sprint, UAT and CPI reports (lib/project-reports.ts) ---

export async function generateSprintReportAction(
  projectId: string,
  input: { sprintId: string; pmNote: string; feedback: string; meetingLink: string }
): Promise<{ id: string }> {
  const user = await requireGenerator(projectId);
  if (input.pmNote.length > 3000 || input.feedback.length > 3000) throw new UserError("Keep the note and the feedback under 3,000 characters each.");
  const link = input.meetingLink.trim();
  if (link && !/^https?:\/\//i.test(link)) throw new UserError("The meeting link should start with http:// or https://.");
  const r = await generateProjectReport({ projectId, kind: "SPRINT", sprintId: input.sprintId, sprintInput: input, actor: user });
  revalidatePath(`/projects/${projectId}/reports`);
  return { id: r.id };
}

/**
 * What the in-browser AI model is told when it drafts the PM's note: the
 * sprint's task titles and states, never points or money (lib/sprint-note-ai.ts).
 * Reads only; nothing is saved.
 */
export async function sprintNoteFactsAction(projectId: string, sprintId: string): Promise<SprintNoteFacts> {
  const user = await requireGenerator(projectId);
  if (!(await aiAssistantAllowed(user, projectId))) throw new UserError("The AI assistant isn't available here.");
  return toSprintNoteFacts(await buildSprintReportData(projectId, sprintId, {}, user));
}

export async function generateUatReportAction(projectId: string, input: { releaseId: string | null; pmNote?: string }): Promise<{ id: string }> {
  const user = await requireGenerator(projectId);
  if ((input.pmNote ?? "").length > 3000) throw new UserError("Keep the note under 3,000 characters.");
  const r = await generateProjectReport({ projectId, kind: "UAT", releaseId: input.releaseId || null, uatNote: input.pmNote, actor: user });
  revalidatePath(`/projects/${projectId}/reports`);
  return { id: r.id };
}

/**
 * What the in-browser AI model is told when it drafts the UAT report's note
 * on blockers and risks: counts, open defects, blocked and failed cases
 * (lib/uat-note-ai.ts). Reads only; nothing is saved.
 */
export async function uatNoteFactsAction(projectId: string, releaseId: string | null): Promise<UatNoteFacts> {
  const user = await requireGenerator(projectId);
  if (!(await aiAssistantAllowed(user, projectId, "UAT"))) throw new UserError("The AI assistant isn't available here.");
  return toUatNoteFacts(await buildUatReportData(projectId, releaseId || null, user));
}

export async function generateCpiReportAction(projectId: string): Promise<{ id: string }> {
  const user = await requireGenerator(projectId);
  const r = await generateProjectReport({ projectId, kind: "CPI", actor: user });
  revalidatePath(`/projects/${projectId}/reports`);
  return { id: r.id };
}

export async function deleteProjectReport(reportId: string) {
  const report = await prisma.projectReport.findUniqueOrThrow({ where: { id: reportId }, select: { id: true, projectId: true, kind: true, title: true } });
  const user = await requireGenerator(report.projectId);
  await prisma.projectReport.delete({ where: { id: reportId } });
  await writeAudit({
    actor: user,
    projectId: report.projectId,
    action: "delete",
    entityType: "ProjectReport",
    entityId: reportId,
    summary: `Deleted the ${(KIND_LABEL[report.kind as ProjectReportKind] ?? "report").toLowerCase()} (${report.title})`,
  });
  revalidatePath(`/projects/${report.projectId}/reports`);
}
