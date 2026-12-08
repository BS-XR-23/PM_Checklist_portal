import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getModuleAccess, meetsLevel } from "@/lib/rbac";
import { canViewReports } from "@/lib/report-access";
import { reportFileName } from "@/lib/status-report";

export const dynamic = "force-dynamic";

/** Downloads a stored status report (.docx). 404s for anyone who can't see the project's reports. */
export async function GET(_req: Request, { params }: { params: { projectId: string; reportId: string } }) {
  const user = await getCurrentUser();
  // Any module access means the user is on the project (getModuleAccess is NONE otherwise).
  if (!user || !canViewReports(user.role) || !meetsLevel(await getModuleAccess(params.projectId, "DASHBOARD"), "READ_LIMITED")) {
    return new NextResponse("Not found", { status: 404 });
  }
  // Scoped by project as well as id, so a report id from another project 404s.
  const report = await prisma.statusReport.findFirst({
    where: { id: params.reportId, projectId: params.projectId },
    select: { docx: true, periodEnd: true, project: { select: { name: true } } },
  });
  if (!report) return new NextResponse("Not found", { status: 404 });
  const fileName = reportFileName(report.project.name, report.periodEnd.toISOString());
  return new NextResponse(Buffer.from(report.docx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
