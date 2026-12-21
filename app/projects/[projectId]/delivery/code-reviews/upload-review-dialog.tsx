"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useActionTransition } from "@/components/ui/action-errors";
import { errorText } from "@/lib/user-error";
import { previewCodeReview, uploadCodeReview, type ReviewPreview } from "./code-review-actions";
import { FlagList, ResultPill } from "./code-reviews-table";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Upload a filled checklist, see what the portal read, then save it. */
export function UploadReviewButton({ projectId, releases }: { projectId: string; releases: { id: string; version: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ReviewPreview | null>(null);
  const [releaseId, setReleaseId] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  const reset = () => {
    setFile(null);
    setPreview(null);
    setReleaseId("");
    setResult(null);
    setError(null);
  };
  const formData = (f: File) => {
    const data = new FormData();
    data.set("file", f);
    return data;
  };
  const choose = (f: File) => {
    reset();
    setFile(f);
    startTransition(async () => {
      try {
        const p = await previewCodeReview(projectId, formData(f));
        setPreview(p);
        setReleaseId(p.releaseId ?? "");
      } catch (e) {
        setError(errorText(e, "Couldn't read the file."));
      }
    });
  };
  const save = () => {
    if (!file || !preview) return;
    setError(null);
    startTransition(async () => {
      try {
        const r = await uploadCodeReview(projectId, formData(file), releaseId || null);
        const items = [r.raised ? `${count(r.raised, "action item")} raised` : null, r.closed ? `${count(r.closed, "action item")} closed` : null].filter(Boolean).join(", ");
        reset();
        setResult(`Saved the review of ${preview.label}.${items ? ` ${items}.` : ""}`);
        router.refresh();
      } catch (e) {
        setError(errorText(e, "Couldn't save the review."));
      }
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          reset();
          setOpen(true);
        }}
        className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
      >
        Upload a review
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-4" onClick={() => !pending && setOpen(false)}>
          <div className="my-8 w-full max-w-2xl space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Upload a code review">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Upload a code review</h3>
              <p className="mt-1 text-sm text-slate-600">Choose the filled BS23 checklist for one pull request (.xlsx). Nothing is saved until you press Save.</p>
            </div>
            <input
              type="file"
              accept=".xlsx,.xls"
              aria-label="Filled checklist"
              disabled={pending}
              onClick={(e) => (e.currentTarget.value = "") /* so the same file can be chosen again */}
              onChange={(e) => e.target.files?.[0] && choose(e.target.files[0])}
              className="block w-full text-sm"
            />
            {pending && !preview && <p className="text-sm text-slate-500">Reading the file…</p>}
            {error && <p className="text-sm text-rose-600">{error}</p>}
            {result && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result}</p>}

            {preview && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-900">{preview.label}</p>
                  <ResultPill counts={preview.counts} />
                  <span className="text-xs text-slate-500">
                    {preview.counts.passed} of {preview.counts.total} checks are YES
                    {preview.counts.failedRecommended > 0 && ` · ${preview.counts.failedRecommended} Recommended failed`}
                  </span>
                </div>
                {preview.pullRequest && <p className="break-words text-sm text-slate-600">{preview.pullRequest}</p>}
                {preview.replaces && (
                  <p className="rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900">
                    {preview.label} already has a review, uploaded {preview.replaces.uploaded} by {preview.replaces.by}. This one will count instead; the earlier one stays in the list.
                  </p>
                )}
                {preview.failed.length > 0 && (
                  <div className="rounded-lg border border-rose-200 px-3 py-2 text-sm">
                    <p className="font-medium text-rose-800">Failed Required checks: each becomes an action item</p>
                    <ul className="mt-1 space-y-1">
                      {preview.failed.map((c) => (
                        <li key={c.key}>
                          <span className="font-medium text-slate-900">{c.short}</span>
                          {c.comment && <span className="text-slate-600">: {c.comment}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {preview.flags.length > 0 && <FlagList flags={preview.flags} />}
                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-medium text-slate-600">Release this pull request goes into</span>
                  <select value={releaseId} disabled={pending} onChange={(e) => setReleaseId(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm">
                    <option value="">Not linked yet</option>
                    {releases.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.version} ({r.name})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={pending} onClick={() => setOpen(false)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50">
                {result ? "Close" : "Cancel"}
              </button>
              {!result && (
                <button type="button" disabled={pending || !preview} onClick={save} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
                  {pending && preview ? "Saving…" : "Save review"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
