import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { countChecks, latestReviews, pullRequestLabel, pullRequestUrl, readParticipants, reviewFlags } from "@/lib/code-review-core";
import { codeReviewAccess, factsOf } from "@/lib/code-reviews";
import { formatDate } from "@/lib/format";
import { StatTile } from "@/components/ui/stat-tile";
import { PageGuide } from "@/components/ui/page-guide";
import { IconAlertTriangle, IconCheckCircle, IconClock, IconLayers } from "@/components/layout/icons";
import { CodeReviewsTable, type ReviewRow } from "./code-reviews-table";
import { UploadReviewButton } from "./upload-review-dialog";

export const dynamic = "force-dynamic";

export default async function CodeReviewsPage(props: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await props.params;
  const access = await codeReviewAccess(projectId);
  if (access === "NONE") notFound();
  const canWrite = access === "WRITE";
  const [reviews, releases] = await Promise.all([
    prisma.codeReview.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, include: { release: { select: { version: true } } } }),
    prisma.release.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, select: { id: true, version: true, name: true } }),
  ]);
  const latest = new Set(latestReviews(reviews).map((r) => r.id));
  const rows: ReviewRow[] = reviews.map((r) => {
    const facts = factsOf(r);
    return {
      id: r.id,
      label: pullRequestLabel(r),
      pullRequest: r.pullRequest,
      url: pullRequestUrl(r.pullRequest),
      branch: r.branch,
      participants: r.participants,
      reviewers: readParticipants(r.participants).reviewers.join(", "),
      reviewType: r.reviewType,
      reviewedOn: r.reviewedOn ? r.reviewedOn.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : null,
      releaseId: r.releaseId,
      releaseVersion: r.release?.version ?? null,
      fileId: r.fileId,
      uploaded: `${formatDate(r.createdAt)} by ${r.uploadedBy}`,
      current: latest.has(r.id),
      counts: countChecks(facts.checks),
      flags: reviewFlags(facts),
      checks: facts.checks,
    };
  });
  const current = rows.filter((r) => r.current);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-base font-semibold text-slate-900">Delivery: Code reviews</h2>
          <p className="text-sm text-slate-500">BS23&apos;s code review checklist for each pull request, filled in Excel and uploaded here. Clients and guests can&apos;t see this page.</p>
        </div>
        <div className="flex items-center gap-2">
          <a href={`/api/projects/${projectId}/code-review-template`} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Download blank checklist
          </a>
          {canWrite && <UploadReviewButton projectId={projectId} releases={releases} />}
        </div>
      </div>

      <PageGuide
        id="delivery-code-reviews"
        title="How this works"
        points={[
          <>Download the blank checklist, fill it in for one pull request, and upload it. The portal reads it and shows what it found before saving.</>,
          <>Each failed <strong>Required</strong> check becomes an action item. Fix it, review again and upload the new sheet: the item closes by itself when the check passes.</>,
          <>Link the review to its release. A release with failed Required checks can still be approved, with a written reason.</>,
          <>Put the full pull request link in the sheet if the project has more than one repository, so #12 in one isn&apos;t taken for #12 in the other.</>,
        ]}
      />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatTile icon={<IconLayers />} iconWrapClass="bg-violet-50 text-violet-600" label="Pull requests reviewed" value={String(current.length)} />
        <StatTile icon={<IconCheckCircle />} iconWrapClass="bg-emerald-50 text-emerald-600" label="No Required check failed" value={String(current.filter((r) => !r.counts.failedRequired).length)} />
        <StatTile icon={<IconAlertTriangle />} iconWrapClass="bg-rose-50 text-rose-600" label="Failed Required checks" value={String(current.reduce((n, r) => n + r.counts.failedRequired, 0))} />
        <StatTile icon={<IconClock />} iconWrapClass="bg-amber-50 text-amber-600" label="Reviews to look at" value={String(current.filter((r) => r.flags.length).length)} />
      </div>

      <CodeReviewsTable projectId={projectId} canWrite={canWrite} releases={releases} rows={rows} />
    </div>
  );
}
