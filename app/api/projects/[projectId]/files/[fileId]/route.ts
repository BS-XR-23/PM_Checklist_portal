import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getModuleAccess, meetsLevel } from "@/lib/rbac";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { readEvidenceFile } from "@/lib/evidence-files";
import { contentDisposition, isInlineType } from "@/lib/evidence-files-core";

export const dynamic = "force-dynamic";

/**
 * Downloads an evidence file. Anyone who can see the checklist the file
 * belongs to can open it (the PM checklist's access for a file not tied to
 * an item); everyone else gets a 404, never a hint the file exists.
 */
export async function GET(_req: Request, { params }: { params: { projectId: string; fileId: string } }) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Not found", { status: 404 });
  const file = await prisma.evidenceFile.findFirst({
    where: { id: params.fileId, projectId: params.projectId },
    include: {
      checklistItem: { select: { type: true } },
      occurrence: { select: { checklistItem: { select: { type: true } } } },
    },
  });
  if (!file) return new NextResponse("Not found", { status: 404 });

  const type = (file.checklistItem?.type ?? file.occurrence?.checklistItem.type ?? "PM") as ChecklistType;
  const moduleName = CHECKLIST_TYPE_BY_KEY[type]?.moduleName ?? "PM_CHECKLIST";
  if (!meetsLevel(await getModuleAccess(params.projectId, moduleName), "READ_LIMITED")) return new NextResponse("Not found", { status: 404 });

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
