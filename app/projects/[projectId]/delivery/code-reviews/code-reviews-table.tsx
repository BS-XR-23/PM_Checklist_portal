"use client";

import { useState } from "react";
import { RowActionsMenu } from "@/components/ui/row-actions-menu";
import { useActionTransition } from "@/components/ui/action-errors";
import { IconChevronDown } from "@/components/layout/icons";
import type { ReviewCheck, countChecks } from "@/lib/code-review-core";
import { deleteCodeReview, setCodeReviewRelease } from "./code-review-actions";

export type ReviewRow = {
  id: string;
  label: string;
  pullRequest: string;
  url: string | null;
  branch: string;
  participants: string;
  reviewers: string;
  reviewType: string;
  reviewedOn: string | null;
  releaseId: string | null;
  releaseVersion: string | null;
  fileId: string | null;
  uploaded: string;
  /** The newest upload for its pull request: the one that counts. */
  current: boolean;
  counts: ReturnType<typeof countChecks>;
  flags: string[];
  checks: ReviewCheck[];
};

const ANSWER_CLASS: Record<ReviewCheck["answer"], string> = {
  YES: "bg-emerald-50 text-emerald-800",
  NO: "bg-rose-50 text-rose-800",
  NA: "bg-slate-100 text-slate-600",
  PERCENT: "bg-slate-100 text-slate-700",
  OTHER: "bg-amber-50 text-amber-800",
  BLANK: "bg-amber-50 text-amber-800",
};

export function ResultPill({ counts }: { counts: ReviewRow["counts"] }) {
  const failed = counts.failedRequired;
  return (
    <span className={`inline-flex w-fit whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${failed ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>
      {failed ? `${failed} Required failed` : "No Required failed"}
    </span>
  );
}

export function CodeReviewsTable({ projectId, canWrite, releases, rows }: { projectId: string; canWrite: boolean; releases: { id: string; version: string; name: string }[]; rows: ReviewRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length) {
    return <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">No code reviews yet. Download the blank checklist, fill it in for a pull request, then upload it here.</p>;
  }
  return (
    <div className="space-y-2">
      {rows.map((r) => {
        const isOpen = open === r.id;
        return (
          <div key={r.id} className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${r.current ? "" : "opacity-75"}`}>
            <div className="flex items-center hover:bg-slate-50/60">
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left">
                <IconChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                <div className="grid min-w-0 flex-1 grid-cols-2 items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <div className="col-span-2 min-w-0 sm:col-span-1">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {r.label}
                      {!r.current && <span className="ml-2 text-xs font-normal text-slate-500">replaced by a later review</span>}
                    </p>
                    <p className="truncate text-xs text-slate-500">{r.pullRequest || r.branch || "No pull request in the sheet"}</p>
                  </div>
                  <span className="truncate text-xs text-slate-500">{r.reviewers ? `Reviewed by ${r.reviewers}` : "No reviewer recorded"}</span>
                  <span className="text-xs text-slate-500">
                    {r.reviewedOn ?? "No date"}
                    {r.releaseVersion && ` · Release ${r.releaseVersion}`}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                    {r.current && r.flags.length > 0 && <span className="whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">{r.flags.length} to look at</span>}
                    <ResultPill counts={r.counts} />
                  </span>
                </div>
              </button>
              {canWrite && (
                <div className="pr-4">
                  <RowActionsMenu
                    actions={[
                      {
                        label: "Delete review",
                        pendingLabel: "Deleting...",
                        danger: true,
                        confirmMessage: `Delete the review of ${r.label} and its Excel file? Its action items close, or go back to what the earlier review said.`,
                        onClick: () => deleteCodeReview(r.id),
                      },
                    ]}
                  />
                </div>
              )}
            </div>
            {isOpen && <Details projectId={projectId} canWrite={canWrite} releases={releases} r={r} />}
          </div>
        );
      })}
    </div>
  );
}

function Details({ projectId, canWrite, releases, r }: { projectId: string; canWrite: boolean; releases: { id: string; version: string; name: string }[]; r: ReviewRow }) {
  const [pending, startTransition] = useActionTransition();
  return (
    <div className="space-y-4 border-t border-slate-100 bg-slate-50/40 p-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Fact label="Pull request">
          {r.url ? (
            <a href={r.url} target="_blank" rel="noreferrer" className="break-words text-indigo-700 underline">
              {r.pullRequest}
            </a>
          ) : (
            r.pullRequest || "—"
          )}
        </Fact>
        <Fact label="Branch">{r.branch || "—"}</Fact>
        <Fact label="Participants">{r.participants || "—"}</Fact>
        <Fact label="Review type">{r.reviewType || "—"}</Fact>
        <Fact label="Release">
          {canWrite ? (
            <select
              aria-label="Release"
              value={r.releaseId ?? ""}
              disabled={pending}
              onChange={(e) => {
                const id = e.target.value || null;
                startTransition(() => setCodeReviewRelease(r.id, id));
              }}
              className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-sm"
            >
              <option value="">Not linked</option>
              {releases.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.version} ({x.name})
                </option>
              ))}
            </select>
          ) : (
            (r.releaseVersion ?? "Not linked")
          )}
        </Fact>
        <Fact label="Uploaded">
          {r.uploaded}
          {r.fileId && (
            <>
              {" · "}
              <a href={`/api/projects/${projectId}/files/${r.fileId}`} className="text-indigo-700 underline">
                Download the Excel file
              </a>
            </>
          )}
        </Fact>
      </div>

      {r.flags.length > 0 && <FlagList flags={r.flags} />}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Check</th>
              <th className="px-3 py-2 font-medium">Preference</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="w-1/2 px-3 py-2 font-medium">Comment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {r.checks.map((c) => (
              <tr key={c.key} className="align-top">
                <td className="px-3 py-2">
                  <p className="text-slate-900" title={c.question}>
                    {c.short}
                  </p>
                  <p className="text-xs text-slate-500">{c.feature}</p>
                </td>
                <td className="px-3 py-2 text-xs text-slate-600">{c.required ? "Required" : "Recommended"}</td>
                <td className="px-3 py-2">
                  <span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium ${ANSWER_CLASS[c.answer]}`}>{c.value || "Not answered"}</span>
                </td>
                <td className="whitespace-pre-wrap break-words px-3 py-2 text-slate-700">{c.comment || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function FlagList({ flags }: { flags: string[] }) {
  return (
    <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p className="font-medium">Worth a look</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {flags.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs font-medium text-slate-500">{label}</p>
      <div className="break-words text-sm text-slate-800">{children}</div>
    </div>
  );
}
