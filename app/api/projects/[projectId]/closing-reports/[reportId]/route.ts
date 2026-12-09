import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getModuleAccess, meetsLevel } from "@/lib/rbac";
import { canViewReports } from "@/lib/report-access";
import { closingReportFileName } from "@/lib/closing-report";

export const dynamic = "force-dynamic";

/** Downloads a stored closing report (.docx). Same audience as the Reports tab. */
export async function GET(_req: Request, { params }: { params: { projectId: string; reportId: string } }) {
  const user = await getCurrentUser();
  if (!user || !canViewReports(user.role) || !meetsLevel(await getModuleAccess(params.projectId, "DASHBOARD"), "READ_LIMITED")) {
    return new NextResponse("Not found", { status: 404 });
  }
  const report = await prisma.closingReport.findFirst({
    where: { id: params.reportId, projectId: params.projectId },
    select: { docx: true, createdAt: true, project: { select: { name: true } } },
  });
  if (!report) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(report.docx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${closingReportFileName(report.project.name, report.createdAt.toISOString())}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
