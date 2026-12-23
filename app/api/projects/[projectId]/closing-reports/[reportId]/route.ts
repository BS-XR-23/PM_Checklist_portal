import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readStoredFile } from "@/lib/file-storage";
import { DOCX_TYPE } from "@/lib/file-storage-core";
import { reportDownloader, seesProjectMoney } from "@/lib/report-guard";
import { closingReportFileName } from "@/lib/closing-report";

export const dynamic = "force-dynamic";

/** Downloads a stored closing report (.docx). Same audience as the Reports tab, with money on the project: the report has the contract and payments. */
export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string; reportId: string }> }) {
  const params = await ctx.params;
  if (!(await reportDownloader(params.projectId)) || !(await seesProjectMoney(params.projectId))) {
    return new NextResponse("Not found", { status: 404 });
  }
  const report = await prisma.closingReport.findFirst({
    where: { id: params.reportId, projectId: params.projectId },
    select: { docx: true, storage: true, storageKey: true, createdAt: true, project: { select: { name: true } } },
  });
  if (!report) return new NextResponse("Not found", { status: 404 });
  let body: Buffer;
  try {
    body = await readStoredFile({ storage: report.storage, storageKey: report.storageKey, bytes: report.docx });
  } catch (err) {
    return new NextResponse(err instanceof Error ? err.message : "File unavailable", { status: 502 });
  }
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": DOCX_TYPE,
      "Content-Length": String(body.length),
      "Content-Disposition": `attachment; filename="${closingReportFileName(report.project.name, report.createdAt.toISOString())}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
