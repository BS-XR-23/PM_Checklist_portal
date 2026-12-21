import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readStoredFile } from "@/lib/file-storage";
import { DOCX_TYPE } from "@/lib/file-storage-core";
import { reportDownloader } from "@/lib/report-guard";
import { reportFileName } from "@/lib/status-report";

export const dynamic = "force-dynamic";

/** Downloads a stored status report (.docx). 404s for anyone who can't see the project's reports. */
export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string; reportId: string }> }) {
  const params = await ctx.params;
  if (!(await reportDownloader(params.projectId))) {
    return new NextResponse("Not found", { status: 404 });
  }
  // Scoped by project as well as id, so a report id from another project 404s.
  const report = await prisma.statusReport.findFirst({
    where: { id: params.reportId, projectId: params.projectId },
    select: { docx: true, storage: true, storageKey: true, periodEnd: true, project: { select: { name: true } } },
  });
  if (!report) return new NextResponse("Not found", { status: 404 });
  let body: Buffer;
  try {
    body = await readStoredFile({ storage: report.storage, storageKey: report.storageKey, bytes: report.docx });
  } catch (err) {
    return new NextResponse(err instanceof Error ? err.message : "File unavailable", { status: 502 });
  }
  const fileName = reportFileName(report.project.name, report.periodEnd.toISOString());
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": DOCX_TYPE,
      "Content-Length": String(body.length),
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
