"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import { ReportCard } from "./report-card";
import { deleteClosingReport, generateClosingReportAction, markClosingReportSentAction, saveClosureForm } from "./report-actions";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";
const primary = "rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50";
const secondary = "rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

type Closure = { summary: string; satisfaction: string; certificateLink: string };
type ReportRow = { id: string; createdAt: string; createdBy: string; sentAt: string | null; sentBy: string | null };

const fmt = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });

export function ClosingPanel({
  projectId,
  canWrite,
  canDownload,
  closure,
  reports,
  gaps,
}: {
  projectId: string;
  canWrite: boolean;
  /** The report has the contract and payments: only for those who see this project's money. */
  canDownload: boolean;
  closure: Closure;
  reports: ReportRow[];
  gaps: string[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<Closure>(closure);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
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
        setError(errorText(e));
      }
    });

  const form = canWrite ? (
    <div className="space-y-4">
      <label className="block">
        <span className={labelClass}>Summary: what was delivered and how it went</span>
        <textarea className={`${inputClass} min-h-[110px]`} value={values.summary} onChange={set("summary")} maxLength={8000} />
      </label>
      <div className="grid gap-4 md:grid-cols-2">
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
      {gaps.length > 0 && <p className="rounded-md bg-warn-50 px-3 py-2 text-xs text-warn-800">Before sending, check: {gaps.join(", ")}.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={primary}
          disabled={pending || dirty}
          title={dirty ? "Save the closure details first" : undefined}
          onClick={() => run(async () => (await generateClosingReportAction(projectId), "Closing report ready: download it below."))}
        >
          {pending ? "Working…" : "Generate closing report"}
        </button>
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
          {dirty ? "Save closure details" : "Closure details saved"}
        </button>
        {message && <p className="text-sm text-good-700">{message}</p>}
        {error && <p className="text-sm text-risk-600">{error}</p>}
      </div>
    </div>
  ) : null;

  const history =
    reports.length === 0 ? null : (
      <ul className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
        {reports.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-sm">
            <span className="text-slate-700">
              {fmt(r.createdAt)} by {r.createdBy}
              {r.sentAt ? (
                <span className="ml-2 rounded-full bg-good-50 px-2 py-0.5 text-xs font-semibold text-good-700">
                  Sent {fmt(r.sentAt)}
                  {r.sentBy ? ` by ${r.sentBy}` : ""}
                </span>
              ) : (
                <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">Draft</span>
              )}
            </span>
            <span className="flex items-center gap-3">
              {canDownload ? (
                <a href={`/api/projects/${projectId}/closing-reports/${r.id}`} className="font-medium text-brand-700 hover:underline">
                  Download .docx
                </a>
              ) : (
                <span className="text-xs text-slate-400" title="The closing report has the contract value and payments">
                  Has money: needs Sees money
                </span>
              )}
              {canWrite && !r.sentAt && (
                <>
                  <button
                    type="button"
                    className="font-medium text-good-700 hover:underline disabled:opacity-50"
                    disabled={pending}
                    onClick={() => void confirmAction("Mark this report as sent to the client? It completes the checklist item.").then((ok) => ok && run(async () => (await markClosingReportSentAction(r.id), "Marked as sent.")))}
                  >
                    Mark sent
                  </button>
                  <button type="button" className="text-slate-400 hover:text-risk-600" disabled={pending} onClick={() => void confirmAction("Delete this draft?").then((ok) => ok && run(() => deleteClosingReport(r.id)))}>
                    Delete
                  </button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    );

  return (
    <ReportCard
      title="Project closing report"
      note={`Built from the whole project: dates, scope, milestones and sign-offs, contract value against what's been collected, change requests, SPI, releases, UAT, risks, team, QMS and the closing checklist. Add what the portal can't know below. The report is filed on the "Send the Project Closure Report" checklist item; mark it sent once it has gone to the client.`}
      form={form}
      history={history}
    />
  );
}
