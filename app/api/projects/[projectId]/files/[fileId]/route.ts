import { NextResponse } from "next/server";
import type { ModuleName } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getModuleAccess, meetsLevel } from "@/lib/rbac";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { codeReviewAccess } from "@/lib/code-reviews";
import { readEvidenceFile } from "@/lib/evidence-files";
import { contentDisposition, isInlineType } from "@/lib/evidence-files-core";

export const dynamic = "force-dynamic";

/**
 * Downloads an evidence file. Anyone who can see the checklist the file
 * belongs to can open it (the PM checklist's access for a file not tied to
 * an item), and so can anyone who can see the release it's attached to. A
 * code review's file needs the same access as the code reviews page;
 * everyone else gets a 404, never a hint the file exists.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string; fileId: string }> }) {
  const params = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Not found", { status: 404 });
  const file = await prisma.evidenceFile.findFirst({
    where: { id: params.fileId, projectId: params.projectId },
    include: {
      checklistItem: { select: { type: true } },
      occurrence: { select: { checklistItem: { select: { type: true } } } },
      codeReview: { select: { id: true } },
    },
  });
  if (!file) return new NextResponse("Not found", { status: 404 });

  const onChecklist = file.checklistItem?.type ?? file.occurrence?.checklistItem.type ?? (file.releaseId || file.codeReview ? null : "PM");
  const modules: ModuleName[] = [];
  if (onChecklist) modules.push(CHECKLIST_TYPE_BY_KEY[onChecklist as ChecklistType]?.moduleName ?? "PM_CHECKLIST");
  if (file.releaseId) modules.push("RELEASE");
  let allowed = false;
  for (const m of modules) if (meetsLevel(await getModuleAccess(params.projectId, m), "READ_LIMITED")) allowed = true;
  if (file.codeReview && (await codeReviewAccess(params.projectId)) !== "NONE") allowed = true;
  if (!allowed) return new NextResponse("Not found", { status: 404 });

  let body: Buffer;
  try {
    body = await readEvidenceFile(file);
  } catch (err) {
    return new NextResponse(err instanceof Error ? err.message : "File unavailable", { status: 502 });
  }
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(body.length),
      "Content-Disposition": contentDisposition(file.fileName, isInlineType(file.contentType)),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}
