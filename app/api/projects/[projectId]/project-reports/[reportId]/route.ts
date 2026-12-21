import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { reportDownloader } from "@/lib/report-guard";
import { renderProjectReport } from "@/lib/project-reports";

export const dynamic = "force-dynamic";

/**
 * Downloads a sprint, UAT or CPI report, built from its stored data for this
 * viewer (a Super Admin's CPI report includes the competency multipliers).
 * 404s for anyone who can't see the project's reports.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string; reportId: string }> }) {
  const params = await ctx.params;
  const user = await reportDownloader(params.projectId);
  if (!user) return new NextResponse("Not found", { status: 404 });
  // Scoped by project as well as id, so a report id from another project 404s.
  const report = await prisma.projectReport.findFirst({ where: { id: params.reportId, projectId: params.projectId }, select: { kind: true, data: true } });
  if (!report) return new NextResponse("Not found", { status: 404 });
  const file = renderProjectReport(report, user);
  return new NextResponse(new Uint8Array(file.body), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": `attachment; filename="${file.fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
