"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { useActionTransition } from "@/components/ui/action-errors";
import { errorText } from "@/lib/user-error";
import type { ReviewForm } from "@/lib/code-review-core";
import { editCodeReview, fillCodeReview, previewCodeReviewForm, type ReviewPreview } from "./code-review-actions";
import { FlagList, ResultPill } from "./code-reviews-table";

/** A standard check as the form shows it (from lib/code-review-core.ts, passed in so the Excel reader stays on the server). */
export type CheckDef = { key: string; feature: string; question: string; short: string; required: boolean; percent: boolean };
type Release = { id: string; version: string; name: string };

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const field = "w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400";

/** A blank form: today's date, Final, and the person filling it in as the reviewer. */
export function blankForm(checks: CheckDef[], today: string, reviewer: string): ReviewForm {
  return { pullRequest: "", branch: "", author: "", reviewers: reviewer, reviewType: "Final", reviewedOn: today, checks: checks.map((c) => ({ key: c.key, value: "", comment: "" })) };
}

/** "Fill in the portal": the BS23 checklist as a form, for a reviewer who'd rather not use Excel. */
export function FillReviewButton({ projectId, checks, releases, today, reviewer }: { projectId: string; checks: CheckDef[]; releases: Release[]; today: string; reviewer: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
        Fill in the portal
      </button>
      {open && <ReviewFormDialog projectId={projectId} checks={checks} releases={releases} initial={blankForm(checks, today, reviewer)} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * The form, then what the portal makes of it (the same preview as an
 * upload), then Save. Editing changes the review in place; its release is
 * changed on the review itself, so the form doesn't ask.
 */
export function ReviewFormDialog({
  projectId,
  checks,
  releases,
  initial,
  editing,
  onClose,
}: {
  projectId: string;
  checks: CheckDef[];
  releases: Release[];
  initial: ReviewForm;
  editing?: { id: string; label: string };
  onClose: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState<ReviewForm>(initial);
  const [preview, setPreview] = useState<ReviewPreview | null>(null);
  const [releaseId, setReleaseId] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  // Any change after Check means checking again.
  const change = (patch: Partial<ReviewForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setPreview(null);
    setError(null);
  };
  const setCheck = (key: string, patch: Partial<ReviewForm["checks"][number]>) => change({ checks: form.checks.map((c) => (c.key === key ? { ...c, ...patch } : c)) });
  const answer = (key: string) => form.checks.find((c) => c.key === key) ?? { key, value: "", comment: "" };

  const check = () =>
    startTransition(async () => {
      try {
        const p = await previewCodeReviewForm(projectId, form, editing?.id);
        setPreview(p);
        if (!editing) setReleaseId(p.releaseId ?? "");
      } catch (e) {
        setError(errorText(e, "Couldn't check the review."));
      }
    });
  const save = () =>
    startTransition(async () => {
      try {
        const r = editing ? await editCodeReview(editing.id, form) : await fillCodeReview(projectId, form, releaseId || null);
        const items = [r.raised ? `${count(r.raised, "action item")} raised` : null, r.closed ? `${count(r.closed, "action item")} closed` : null].filter(Boolean).join(", ");
        setResult(`${editing ? "Saved the changes to" : "Saved"} the review of ${preview?.label ?? "the pull request"}.${items ? ` ${items}.` : ""}`);
        setPreview(null);
        router.refresh();
      } catch (e) {
        setError(errorText(e, "Couldn't save the review."));
      }
    });

  const groups = checks.reduce<{ feature: string; checks: CheckDef[] }[]>((g, c) => {
    const last = g[g.length - 1];
    if (last && last.feature === c.feature) last.checks.push(c);
    else g.push({ feature: c.feature, checks: [c] });
    return g;
  }, []);
  const answered = checks.filter((c) => answer(c.key).value).length;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-2 sm:p-4" onClick={() => !pending && onClose()}>
      <div className="my-4 w-full max-w-4xl space-y-4 rounded-xl bg-white p-4 shadow-xl sm:my-8 sm:p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={editing ? "Edit code review" : "Fill in a code review"}>
        <div>
          <h3 className="text-base font-semibold text-slate-900">{editing ? `Edit the review of ${editing.label}` : "Fill in a code review"}</h3>
          <p className="mt-1 text-sm text-slate-600">
            BS23&apos;s code review checklist for one pull request. Answer every Required check, and say what&apos;s wrong for each one that fails: it becomes an action item. The portal keeps an Excel copy in the BS23 layout.
          </p>
        </div>

        {result ? (
          <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result}</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Labelled label="Pull request" hint="The full link, or its number (#12)">
                <input className={field} value={form.pullRequest} onChange={(e) => change({ pullRequest: e.target.value })} disabled={pending} placeholder="https://github.com/team/app/pull/12" />
              </Labelled>
              <Labelled label="Git branch" hint="For example feature/login → develop">
                <input className={field} value={form.branch} onChange={(e) => change({ branch: e.target.value })} disabled={pending} />
              </Labelled>
              <Labelled label="Author" hint="Who wrote the code">
                <input className={field} value={form.author} onChange={(e) => change({ author: e.target.value })} disabled={pending} />
              </Labelled>
              <Labelled label="Reviewers" hint="Separate names with commas">
                <input className={field} value={form.reviewers} onChange={(e) => change({ reviewers: e.target.value })} disabled={pending} />
              </Labelled>
              <Labelled label="Review date">
                <input type="date" className={field} value={form.reviewedOn} onChange={(e) => change({ reviewedOn: e.target.value })} disabled={pending} />
              </Labelled>
              <Labelled label="Review type" hint="Draft until the fixes are checked">
                <select className={field} value={form.reviewType} onChange={(e) => change({ reviewType: e.target.value })} disabled={pending}>
                  <option value="">Choose…</option>
                  <option value="Draft">Draft</option>
                  <option value="Final">Final</option>
                </select>
              </Labelled>
            </div>

            <div className="space-y-4">
              {groups.map((g) => (
                <section key={g.feature} aria-label={g.feature}>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.feature}</h4>
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {g.checks.map((c) => {
                      const a = answer(c.key);
                      const pct = /^(\d{1,3}(?:\.\d)?)%$/.exec(a.value)?.[1] ?? "";
                      const failed = c.required && a.value === "NO";
                      return (
                        <li key={c.key} className="space-y-2 p-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 basis-64">
                              <p className="text-sm font-medium text-slate-900">
                                {c.short}{" "}
                                <span className={clsx("ml-1 rounded px-1.5 py-0.5 text-[11px] font-medium", c.required ? "bg-risk-50 text-risk-700" : "bg-slate-100 text-slate-600")}>{c.required ? "Required" : "Recommended"}</span>
                              </p>
                              <p className="text-xs text-slate-500">{c.question}</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={`${c.short}: answer`}>
                              {(["YES", "NO", "N/A"] as const).map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  role="radio"
                                  aria-checked={a.value === v}
                                  disabled={pending}
                                  onClick={() => setCheck(c.key, { value: a.value === v ? "" : v })}
                                  className={clsx(
                                    "rounded-md border px-2.5 py-1 text-xs font-semibold",
                                    a.value === v
                                      ? v === "YES"
                                        ? "border-emerald-600 bg-emerald-600 text-white"
                                        : v === "NO"
                                          ? "border-risk-600 bg-risk-600 text-white"
                                          : "border-slate-600 bg-slate-600 text-white"
                                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                                  )}
                                >
                                  {v}
                                </button>
                              ))}
                              {c.percent && (
                                <label className="ml-1 flex items-center gap-1 text-xs text-slate-600">
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    inputMode="decimal"
                                    aria-label={`${c.short}: coverage percent`}
                                    value={pct}
                                    disabled={pending}
                                    onChange={(e) => setCheck(c.key, { value: e.target.value === "" ? "" : `${e.target.value}%` })}
                                    className="w-16 rounded-md border border-slate-300 px-1.5 py-1 text-xs"
                                  />
                                  %
                                </label>
                              )}
                            </div>
                          </div>
                          <textarea
                            rows={failed ? 2 : 1}
                            value={a.comment}
                            disabled={pending}
                            onChange={(e) => setCheck(c.key, { comment: e.target.value })}
                            aria-label={`${c.short}: comment`}
                            placeholder={failed ? "What's wrong, and where (required)" : "Comment (optional)"}
                            className={clsx(field, "text-sm", failed && !a.comment.trim() && "border-risk-300")}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              {answered} of {checks.length} checks answered.
            </p>

            {preview && (
              <div className="space-y-3 rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-900">{preview.label}</p>
                  <ResultPill counts={preview.counts} />
                  <span className="text-xs text-slate-500">
                    {preview.counts.passed} of {preview.counts.total} checks are YES
                    {preview.counts.failedRecommended > 0 && ` · ${preview.counts.failedRecommended} Recommended failed`}
                  </span>
                </div>
                {preview.replaces && (
                  <p className="rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900">
                    {preview.label} already has a review, saved {preview.replaces.uploaded} by {preview.replaces.by}. This one will count instead; the earlier one stays in the list.
                  </p>
                )}
                {preview.failed.length > 0 && (
                  <p className="text-sm text-risk-800">
                    {editing ? "Failed Required checks keep their action items: " : "Each failed Required check becomes an action item: "}
                    {preview.failed.map((c) => c.short).join(", ")}.
                  </p>
                )}
                {preview.flags.length > 0 && <FlagList flags={preview.flags} />}
                {!editing && (
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs font-medium text-slate-600">Release this pull request goes into</span>
                    <select value={releaseId} disabled={pending} onChange={(e) => setReleaseId(e.target.value)} className={field}>
                      <option value="">Not linked yet</option>
                      {releases.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.version} ({r.name})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
          </>
        )}

        {error && <p className="text-sm text-risk-600">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={pending} onClick={onClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50">
            {result ? "Close" : "Cancel"}
          </button>
          {!result &&
            (preview ? (
              <button type="button" disabled={pending} onClick={save} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
                {pending ? "Saving…" : editing ? "Save changes" : "Save review"}
              </button>
            ) : (
              <button type="button" disabled={pending} onClick={check} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
                {pending ? "Checking…" : "Check"}
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}

function Labelled({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}
