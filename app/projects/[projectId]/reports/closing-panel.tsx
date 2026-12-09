"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteClosingReport, generateClosingReportAction, markClosingReportSentAction, saveClosureForm } from "./report-actions";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";
const primary = "rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50";
const secondary = "rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

type Closure = { summary: string; lessonsLearned: string; satisfaction: string; certificateLink: string };
type ReportRow = { id: string; createdAt: string; createdBy: string; sentAt: string | null; sentBy: string | null };

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function ClosingPanel({ projectId, canWrite, closure, reports, gaps }: { projectId: string; canWrite: boolean; closure: Closure; reports: ReportRow[]; gaps: string[] }) {
  const router = useRouter();
  const [values, setValues] = useState<Closure>(closure);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = JSON.stringify(values) !== JSON.stringify(closure);
  const set = (k: keyof Closure) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const run = (fn: () => Promise<string | void>) =>
    startTransition(async () => {
      setError(null);
      setMessage(null);
      try {
        const m = await fn();
        if (m) setMessage(m);
        router.refresh();
      } catch (e) {
        setError(errText(e));
      }
    });

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-800">Project closing report</h2>
        <p className="mt-1 text-sm text-slate-600">
          Built from the whole project: dates, scope, milestones and sign-offs, contract value against what&apos;s been collected, change requests, SPI, releases, UAT, risks,
          team, QMS and the closing checklist. Add below what the portal can&apos;t know. The report is filed on the &quot;Send the Project Closure Report&quot; checklist item;
          mark it sent when it has gone to the client.
        </p>
      </div>

      {canWrite && (
        <div className="space-y-3">
          <label className="block">
            <span className={labelClass}>Summary: what was delivered and how it went</span>
            <textarea className={`${inputClass} min-h-[72px]`} value={values.summary} onChange={set("summary")} maxLength={8000} />
          </label>
          <label className="block">
            <span className={labelClass}>Lessons learned</span>
            <textarea className={`${inputClass} min-h-[72px]`} value={values.lessonsLearned} onChange={set("lessonsLearned")} maxLength={8000} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Customer satisfaction result</span>
              <input className={inputClass} value={values.satisfaction} onChange={set("satisfaction")} placeholder="4.5 / 5 on the closing survey" maxLength={2000} />
            </label>
            <label className="block">
              <span className={labelClass}>Completion certificate link</span>
              <input className={inputClass} value={values.certificateLink} onChange={set("certificateLink")} placeholder="https://…" />
              <span className="mt-1 block text-[11px] text-slate-500">Also completes &quot;Obtain the formal completion certificate&quot; with this link.</span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={secondary}
              disabled={pending || !dirty}
              onClick={() =>
                run(async () => {
                  const r = await saveClosureForm(projectId, values);
                  return r.certificateFiled ? "Saved, and the completion certificate is filed on the checklist." : "Saved.";
                })
              }
            >
              Save closure details
            </button>
            <button
              type="button"
              className={primary}
              disabled={pending || dirty}
              title={dirty ? "Save the closure details first" : undefined}
              onClick={() => run(async () => (await generateClosingReportAction(projectId), "Closing report ready: download it below."))}
            >
              {pending ? "Working…" : "Generate closing report"}
            </button>
          </div>
          {gaps.length > 0 && <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">Before sending, check: {gaps.join(", ")}.</p>}
        </div>
      )}
      {message && <p className="text-sm text-emerald-700">{message}</p>}
      {error && <p className="text-sm text-rose-600">{error}</p>}

      {reports.length > 0 ? (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {reports.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="text-slate-700">
                {fmt(r.createdAt)} by {r.createdBy}
                {r.sentAt ? (
                  <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                    Sent {fmt(r.sentAt)}
                    {r.sentBy ? ` by ${r.sentBy}` : ""}
                  </span>
                ) : (
                  <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Draft</span>
                )}
              </span>
              <span className="flex items-center gap-3">
                <a href={`/api/projects/${projectId}/closing-reports/${r.id}`} className="font-medium text-blue-700 hover:underline">
                  Download .docx
                </a>
                {canWrite && !r.sentAt && (
                  <>
                    <button
                      type="button"
                      className="font-medium text-emerald-700 hover:underline disabled:opacity-50"
                      disabled={pending}
                      onClick={() => confirm("Mark this report as sent to the client? It completes the checklist item.") && run(async () => (await markClosingReportSentAction(r.id), "Marked as sent."))}
                    >
                      Mark sent
                    </button>
                    <button type="button" className="text-slate-400 hover:text-red-600" disabled={pending} onClick={() => confirm("Delete this draft?") && run(() => deleteClosingReport(r.id))}>
                      Delete
                    </button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">No closing report yet.</p>
      )}
    </section>
  );
}
