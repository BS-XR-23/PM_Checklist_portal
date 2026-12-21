"use client";

import Link from "next/link";
import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { errorText } from "@/lib/user-error";
import { saveCodeReviewReason } from "./release-actions";

export type ReleaseCodeReviews = {
  reviews: { id: string; label: string; failed: string[] }[];
  failed: number;
  needsReason: boolean;
  reason: { text: string; by: string; on: string } | null;
};

/** The release's pull requests, and the reason box when a Required check failed. */
export function ReleaseCodeReviewsPanel({ projectId, releaseId, canWrite, data }: { projectId: string; releaseId: string; canWrite: boolean; data: ReleaseCodeReviews }) {
  const [text, setText] = useState(data.reason?.text ?? "");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const page = `/projects/${projectId}/delivery/code-reviews`;

  if (!data.reviews.length) {
    return (
      <p className="text-sm text-slate-500">
        None linked to this release yet.{" "}
        <Link href={page} className="text-indigo-700 underline">
          Open Code reviews
        </Link>
      </p>
    );
  }
  const save = () => {
    setError(null);
    startTransition(async () => {
      try {
        await saveCodeReviewReason(releaseId, text);
        setEditing(false);
      } catch (e) {
        setError(errorText(e, "Couldn't save the reason."));
      }
    });
  };
  const showBox = canWrite && data.failed > 0 && (data.needsReason || editing);

  return (
    <div className="space-y-2">
      <ul className="space-y-1 text-sm">
        {data.reviews.map((r) => (
          <li key={r.id}>
            <Link href={page} className="text-indigo-700 underline">
              {r.label}
            </Link>
            : {r.failed.length ? <span className="text-rose-800">failed {r.failed.join(", ")}</span> : "no Required check failed"}
          </li>
        ))}
      </ul>
      {data.failed > 0 && data.reason && !data.needsReason && !editing && (
        <p className="text-sm text-slate-700">
          <strong>Going out anyway:</strong> {data.reason.text}{" "}
          <span className="text-xs text-slate-500">
            {data.reason.by}, {data.reason.on}
          </span>{" "}
          {canWrite && (
            <button type="button" onClick={() => setEditing(true)} className="text-xs text-indigo-700 underline">
              Change
            </button>
          )}
        </p>
      )}
      {data.needsReason && !canWrite && <p className="text-sm text-amber-800">Needs fixing, or a written reason, before it&apos;s approved.</p>}
      {showBox && (
        <div className="space-y-2 rounded-lg bg-amber-50 p-3">
          <label className="block text-sm text-amber-900">
            {data.reason && data.needsReason ? "A newer review failed since the last reason. " : ""}
            To approve this release without fixing {data.failed === 1 ? "it" : "them"}, write why it can go out:
            <textarea value={text} onChange={(e) => setText(e.target.value)} disabled={pending} rows={2} maxLength={1000} className="mt-1 w-full rounded border border-amber-200 bg-white px-2 py-1.5 text-sm text-slate-900" />
          </label>
          {error && <p className="text-xs text-rose-700">{error}</p>}
          <button type="button" onClick={save} disabled={pending || !text.trim()} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50">
            {pending ? "Saving…" : "Save reason"}
          </button>
        </div>
      )}
    </div>
  );
}
