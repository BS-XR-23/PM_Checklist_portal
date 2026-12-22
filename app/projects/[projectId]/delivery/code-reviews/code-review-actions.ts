"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { countChecks, failedRequired, mentionedRelease, otherProject, pullRequestKey, pullRequestLabel, readReviewForm, reviewFlags, type ReviewCheck, type ReviewFacts, type ReviewForm } from "@/lib/code-review-core";
import { editCodeReviewForm, linkCodeReview, readReviewFile, removeCodeReview, requireCodeReviewWrite, saveCodeReview, saveCodeReviewForm } from "@/lib/code-reviews";
import { formatDate, toDateInputValue } from "@/lib/format";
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

/** What the portal makes of a review before it's saved. `editing` is the review being changed, which doesn't count as an earlier one. */
async function describe(projectId: string, facts: ReviewFacts, opts: { sheetProject?: string; editing?: string } = {}): Promise<ReviewPreview> {
  const key = pullRequestKey(facts);
  const [project, releases, earlier] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } }),
    prisma.release.findMany({ where: { projectId }, select: { id: true, version: true } }),
    key ? prisma.codeReview.findFirst({ where: { projectId, prKey: key, ...(opts.editing ? { id: { not: opts.editing } } : {}) }, orderBy: { createdAt: "desc" } }) : null,
  ]);
  const flags = reviewFlags(facts);
  if (opts.sheetProject && otherProject(opts.sheetProject, project.name)) flags.unshift(`The sheet is for "${opts.sheetProject}". Check this is the right file.`);
  const before = earlier?.reviewedOn?.toISOString().slice(0, 10);
  if (before && facts.reviewedOn && facts.reviewedOn < before) flags.unshift(`This review is dated ${facts.reviewedOn}, before the one already saved (${before}). Check it's the newer review.`);
  return {
    label: pullRequestLabel(facts),
    pullRequest: facts.pullRequest || facts.branch,
    participants: facts.participants,
    reviewedOn: facts.reviewedOn,
    counts: countChecks(facts.checks),
    failed: failedRequired(facts.checks),
    flags,
    replaces: earlier && !opts.editing ? { uploaded: formatDate(earlier.createdAt), by: earlier.uploadedBy } : null,
    releaseId: earlier?.releaseId ?? mentionedRelease(facts, releases)?.id ?? null,
  };
}

/** Reads the sheet and says what it found, without saving anything. */
export async function previewCodeReview(projectId: string, formData: FormData): Promise<ReviewPreview> {
  await requireCodeReviewWrite(projectId);
  const { parsed } = await readReviewFile(formData);
  return describe(projectId, parsed, { sheetProject: parsed.projectName });
}

/** Checks the portal's form and says what it found, without saving anything. */
export async function previewCodeReviewForm(projectId: string, form: ReviewForm, editing?: string): Promise<ReviewPreview> {
  await requireCodeReviewWrite(projectId);
  return describe(projectId, readReviewForm(form, toDateInputValue(new Date())!), { editing });
}

export async function fillCodeReview(projectId: string, form: ReviewForm, releaseId: string | null) {
  const actor = await requireCodeReviewWrite(projectId);
  const { raised, closed } = await saveCodeReviewForm({ actor, projectId, form, releaseId });
  revalidateReviews(projectId);
  return { raised, closed };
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

export async function editCodeReview(id: string, form: ReviewForm) {
  const { review, actor } = await reviewToChange(id);
  const { raised, closed } = await editCodeReviewForm(actor, review, form);
  revalidateReviews(review.projectId);
  return { raised, closed };
}
