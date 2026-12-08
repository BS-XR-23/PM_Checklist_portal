"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, requireProjectAccess, writeAudit } from "@/lib/rbac";
import { parseDateInput } from "@/lib/format";
import { canGenerateReports } from "@/lib/report-access";
import { emailStatusReport, generateStatusReport } from "@/lib/status-report-service";

async function requireGenerator(projectId: string) {
  const user = await requireProjectAccess(projectId);
  if (!canGenerateReports(user.role, await getModuleAccess(projectId, "PM_CHECKLIST"))) throw new Error("Only the project's PM or a Super Admin can make status reports.");
  return user;
}

export async function generateStatusReportAction(
  projectId: string,
  input: { start: string; end: string; commentary: string; email: boolean }
): Promise<{ id: string; emailed: number }> {
  const user = await requireGenerator(projectId);
  const start = parseDateInput(input.start);
  const end = parseDateInput(input.end);
  if (!start || !end) throw new Error("Choose the period's start and end dates.");
  if (input.commentary.length > 5000) throw new Error("Keep the commentary under 5,000 characters.");
  const report = await generateStatusReport({ projectId, start, end, commentary: input.commentary, actor: user, trigger: "manual" });
  const emailed = input.email ? await emailStatusReport(report, projectId) : 0;
  revalidatePath(`/projects/${projectId}/reports`);
  return { id: report.id, emailed };
}

export async function deleteStatusReport(reportId: string) {
  const report = await prisma.statusReport.findUniqueOrThrow({ where: { id: reportId }, select: { id: true, projectId: true, periodEnd: true } });
  const user = await requireGenerator(report.projectId);
  await prisma.statusReport.delete({ where: { id: reportId } });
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
