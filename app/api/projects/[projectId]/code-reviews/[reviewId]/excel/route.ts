import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { codeReviewAccess, factsOf } from "@/lib/code-reviews";
import { pullRequestLabel } from "@/lib/code-review-core";
import { buildCodeReviewTemplate } from "@/lib/code-review-template";
import { contentDisposition, safeFileName } from "@/lib/evidence-files-core";
import { toDateInputValue } from "@/lib/format";

export const dynamic = "force-dynamic";

/**
 * A review as BS23's checklist, filled in: how a review completed on the
 * portal's form is kept as an Excel file. An uploaded review downloads its
 * own file instead (the files route). Same access as the Code reviews page.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ projectId: string; reviewId: string }> }) {
  const { projectId, reviewId } = await ctx.params;
  if ((await codeReviewAccess(projectId)) === "NONE") return new NextResponse("Not found", { status: 404 });
  const review = await prisma.codeReview.findFirst({ where: { id: reviewId, projectId }, include: { project: { select: { name: true } } } });
  if (!review) return new NextResponse("Not found", { status: 404 });

  const facts = factsOf(review);
  const file = buildCodeReviewTemplate({ projectName: review.project.name, date: facts.reviewedOn ?? toDateInputValue(review.createdAt)!, review: facts });
  const name = `Code-Review_${review.project.name}_${pullRequestLabel(review).replace(/^#/, "PR-")}_${facts.reviewedOn ?? ""}`.replace(/_$/, "");
  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": contentDisposition(safeFileName(`${name}.xlsx`), false),
      "Cache-Control": "private, no-store",
    },
  });
}
