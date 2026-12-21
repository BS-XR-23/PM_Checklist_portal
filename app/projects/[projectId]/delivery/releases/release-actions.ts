"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { syncUatSignoffItem } from "@/lib/uat-signoff";
import { readReason, releaseReviewState } from "@/lib/code-review-core";
import { checksOf, reviewsByRelease } from "@/lib/code-reviews";
import { UserError } from "@/lib/user-error";
import type { ReleaseType } from "@prisma/client";

function revalidateReleases(projectId: string) {
  revalidatePath(`/projects/${projectId}/delivery/releases`);
  revalidatePath(`/projects/${projectId}/delivery`);
  revalidatePath(`/projects/${projectId}/delivery/uat`);
  revalidatePath(`/projects/${projectId}/activity`);
}

export async function createRelease(
  projectId: string,
  input: { version: string; name: string; type: ReleaseType; environment?: string | null }
) {
  const user = await requireModuleWrite(projectId, "RELEASE");

  const created = await prisma.release.create({
    data: { projectId, version: input.version, name: input.name, type: input.type, environment: input.environment || null },
  });

  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "Release",
    entityId: created.id,
    summary: `Added release "${input.version} — ${input.name}"`,
  });

  revalidateReleases(projectId);
  return created;
}

export async function updateRelease(
  id: string,
  projectId: string,
  data: Partial<{
    version: string;
    name: string;
    type: ReleaseType;
    environment: string | null;
    releaseDate: string | null;
    ownerPersonId: string | null;
    relatedMilestoneId: string | null;
    buildNumber: string | null;
    releaseNotes: string | null;
    deploymentStatus: string;
    rollbackVersion: string | null;
    approvalStatus: string;
    postReleaseValidation: string | null;
    knownIssues: string | null;
    uatSignoffStatus: string;
    uatSignoffDate: string | null;
    uatFeedback: string | null;
  }>
) {
  const existing = await prisma.release.findUniqueOrThrow({ where: { id } });
  const user = await requireModuleWrite(existing.projectId, "RELEASE");

  // Failed Required code review checks warn: approving needs a written reason.
  if (data.approvalStatus === "Approved" && existing.approvalStatus !== "Approved") {
    const { failed, needsReason } = await codeReviewState(existing);
    if (needsReason) {
      throw new UserError(
        `${failed} Required code review check${failed === 1 ? "" : "s"} failed for this release. Fix ${failed === 1 ? "it" : "them"} and upload a new review, or write why the release can go out anyway (Code reviews, below), then approve it.`
      );
    }
  }

  await prisma.release.update({
    where: { id },
    data: {
      ...(data.version !== undefined ? { version: data.version } : {}),
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.type !== undefined ? { type: data.type } : {}),
      ...(data.environment !== undefined ? { environment: data.environment || null } : {}),
      ...(data.releaseDate !== undefined ? { releaseDate: data.releaseDate ? new Date(data.releaseDate) : null } : {}),
      ...(data.ownerPersonId !== undefined ? { ownerPersonId: data.ownerPersonId || null } : {}),
      ...(data.relatedMilestoneId !== undefined ? { relatedMilestoneId: data.relatedMilestoneId || null } : {}),
      ...(data.buildNumber !== undefined ? { buildNumber: data.buildNumber || null } : {}),
      ...(data.releaseNotes !== undefined ? { releaseNotes: data.releaseNotes || null } : {}),
      ...(data.deploymentStatus !== undefined ? { deploymentStatus: data.deploymentStatus } : {}),
      ...(data.rollbackVersion !== undefined ? { rollbackVersion: data.rollbackVersion || null } : {}),
      ...(data.approvalStatus !== undefined ? { approvalStatus: data.approvalStatus } : {}),
      ...(data.postReleaseValidation !== undefined ? { postReleaseValidation: data.postReleaseValidation || null } : {}),
      ...(data.knownIssues !== undefined ? { knownIssues: data.knownIssues || null } : {}),
      ...(data.uatSignoffStatus !== undefined ? { uatSignoffStatus: data.uatSignoffStatus } : {}),
      ...(data.uatSignoffDate !== undefined ? { uatSignoffDate: data.uatSignoffDate ? new Date(data.uatSignoffDate) : null } : {}),
      ...(data.uatFeedback !== undefined ? { uatFeedback: data.uatFeedback || null } : {}),
    },
  });

  await writeAudit({
    actor: user,
    projectId: existing.projectId,
    action: "update",
    entityType: "Release",
    entityId: id,
    summary: `Updated release "${existing.version} — ${existing.name}"`,
    diff: { before: existing, changes: data },
  });

  // The release's UAT sign-off is the one record; the PM checklist's UAT
  // sign-off item follows it (lib/uat-signoff.ts).
  if (data.uatSignoffStatus !== undefined && data.uatSignoffStatus !== existing.uatSignoffStatus) {
    const synced = await syncUatSignoffItem(existing.projectId);
    if (synced) {
      await writeAudit({
        actor: user,
        projectId: existing.projectId,
        action: "update",
        entityType: "ChecklistItem",
        summary:
          synced === "completed"
            ? `Completed "Obtain UAT sign-off from client" from release ${existing.version}'s sign-off`
            : `Reopened "Obtain UAT sign-off from client": no release is signed off any more`,
      });
    }
    revalidatePath(`/projects/${existing.projectId}/checklist/pm`);
    revalidatePath(`/projects/${existing.projectId}/checklist/qms`);
    revalidatePath(`/projects/${existing.projectId}/dashboard`);
  }

  revalidateReleases(existing.projectId);
}

const codeReviewState = async (release: { id: string; projectId: string; codeReviewReason: unknown }) =>
  releaseReviewState(
    ((await reviewsByRelease(release.projectId)).get(release.id) ?? []).map((r) => ({ id: r.id, checks: checksOf(r) })),
    readReason(release.codeReviewReason)
  );

/** Why the release goes out with failed Required checks. It covers the reviews failing now; a new failing review asks again. */
export async function saveCodeReviewReason(id: string, text: string) {
  const existing = await prisma.release.findUniqueOrThrow({ where: { id } });
  const user = await requireModuleWrite(existing.projectId, "RELEASE");
  const reason = text.trim();
  if (reason.length < 10) throw new UserError("Write the reason in a sentence: what is accepted, and until when.");
  if (reason.length > 1000) throw new UserError("Keep the reason under 1,000 characters.");
  const { failing } = await codeReviewState(existing);
  if (!failing.length) throw new UserError("No Required check is failing any more, so no reason is needed. Reload the page.");

  await prisma.release.update({ where: { id }, data: { codeReviewReason: { text: reason, by: user.name, at: new Date().toISOString(), reviewIds: failing } } });
  await writeAudit({
    actor: user,
    projectId: existing.projectId,
    action: "update",
    entityType: "Release",
    entityId: id,
    summary: `Accepted failed code review checks for release "${existing.version}": ${reason.slice(0, 200)}`,
  });
  revalidateReleases(existing.projectId);
}

export async function deleteRelease(id: string, _projectId: string) {
  const existing = await prisma.release.findUniqueOrThrow({ where: { id } });
  const user = await requireModuleWrite(existing.projectId, "RELEASE");

  await prisma.release.delete({ where: { id } });

  await writeAudit({
    actor: user,
    projectId: existing.projectId,
    action: "delete",
    entityType: "Release",
    entityId: id,
    summary: `Deleted release "${existing.version} — ${existing.name}"`,
    diff: { before: existing },
  });

  if (existing.uatSignoffStatus === "Signed" && (await syncUatSignoffItem(existing.projectId)) === "reopened") {
    await writeAudit({
      actor: user,
      projectId: existing.projectId,
      action: "update",
      entityType: "ChecklistItem",
      summary: `Reopened "Obtain UAT sign-off from client": its signed release was deleted`,
    });
    revalidatePath(`/projects/${existing.projectId}/checklist/pm`);
  }

  revalidateReleases(existing.projectId);
}
