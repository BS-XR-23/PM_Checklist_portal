import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { codeReviewAccess } from "@/lib/code-reviews";
import { buildCodeReviewTemplate } from "@/lib/code-review-template";
import { contentDisposition, safeFileName } from "@/lib/evidence-files-core";
import { toDateInputValue } from "@/lib/format";

export const dynamic = "force-dynamic";

/** BS23's blank code review checklist, with the project's name and today's date filled in. */
export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await ctx.params;
  if ((await codeReviewAccess(projectId)) === "NONE") return new NextResponse("Not found", { status: 404 });
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true } });
  if (!project) return new NextResponse("Not found", { status: 404 });

  const file = buildCodeReviewTemplate({ projectName: project.name, date: toDateInputValue(new Date())! });
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": contentDisposition(safeFileName(`Code-Review-Checklist_${project.name}.xlsx`), false),
      "Cache-Control": "private, no-store",
    },
  });
}
