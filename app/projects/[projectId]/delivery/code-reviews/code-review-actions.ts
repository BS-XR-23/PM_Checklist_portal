"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { countChecks, failedRequired, mentionedRelease, otherProject, pullRequestKey, pullRequestLabel, reviewFlags, type ReviewCheck } from "@/lib/code-review-core";
import { linkCodeReview, readReviewFile, removeCodeReview, requireCodeReviewWrite, saveCodeReview } from "@/lib/code-reviews";
import { formatDate } from "@/lib/format";
import { UserError } from "@/lib/user-error";

function revalidateReviews(projectId: string) {
  for (const path of ["delivery/code-reviews", "delivery/releases", "decisions", "activity"]) revalidatePath(`/projects/${projectId}/${path}`);
}

export type ReviewPreview = {
  label: string;
  pullRequest: string;
  participants: string;
  reviewedOn: string | null;
  counts: ReturnType<typeof countChecks>;
  failed: ReviewCheck[];
  flags: string[];
  /** Set when this pull request already has a review: this upload becomes the one that counts. */
  replaces: { uploaded: string; by: string } | null;
  releaseId: string | null;
};

/** Reads the sheet and says what it found, without saving anything. */
export async function previewCodeReview(projectId: string, formData: FormData): Promise<ReviewPreview> {
  await requireCodeReviewWrite(projectId);
  const { parsed } = await readReviewFile(formData);
  const key = pullRequestKey(parsed);
  const [project, releases, earlier] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } }),
    prisma.release.findMany({ where: { projectId }, select: { id: true, version: true } }),
    key ? prisma.codeReview.findFirst({ where: { projectId, prKey: key }, orderBy: { createdAt: "desc" } }) : null,
  ]);
  const flags = reviewFlags(parsed);
  if (otherProject(parsed.projectName, project.name)) flags.unshift(`The sheet is for "${parsed.projectName}". Check this is the right file.`);
  const before = earlier?.reviewedOn?.toISOString().slice(0, 10);
  if (before && parsed.reviewedOn && parsed.reviewedOn < before) flags.unshift(`This review is dated ${parsed.reviewedOn}, before the one already uploaded (${before}). Check it's the newer file.`);
  return {
    label: pullRequestLabel(parsed),
    pullRequest: parsed.pullRequest || parsed.branch,
    participants: parsed.participants,
    reviewedOn: parsed.reviewedOn,
    counts: countChecks(parsed.checks),
    failed: failedRequired(parsed.checks),
    flags,
    replaces: earlier && { uploaded: formatDate(earlier.createdAt), by: earlier.uploadedBy },
    releaseId: earlier?.releaseId ?? mentionedRelease(parsed, releases)?.id ?? null,
  };
}

export async function uploadCodeReview(projectId: string, formData: FormData, releaseId: string | null) {
  const actor = await requireCodeReviewWrite(projectId);
  const { raised, closed } = await saveCodeReview({ actor, projectId, formData, releaseId });
  revalidateReviews(projectId);
  return { raised, closed };
}

async function reviewToChange(id: string) {
  const review = await prisma.codeReview.findUnique({ where: { id } });
  if (!review) throw new UserError("That review no longer exists. Reload the page.");
  return { review, actor: await requireCodeReviewWrite(review.projectId) };
}

export async function setCodeReviewRelease(id: string, releaseId: string | null) {
  const { review, actor } = await reviewToChange(id);
  await linkCodeReview(actor, review, releaseId);
  revalidateReviews(review.projectId);
}

export async function deleteCodeReview(id: string) {
  const { review, actor } = await reviewToChange(id);
  await removeCodeReview(actor, review);
  revalidateReviews(review.projectId);
}
