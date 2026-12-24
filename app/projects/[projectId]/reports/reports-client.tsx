"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { deleteStatusReport, generateStatusReportAction } from "./report-actions";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";
const primary = "rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50";

export function GenerateReportForm({ projectId, defaultStart, defaultEnd, emailOn }: { projectId: string; defaultStart: string; defaultEnd: string; emailOn: boolean }) {
  const [start, setStart] = useState(defaultStart);
  const [end, setEnd] = useState(defaultEnd);
  const [commentary, setCommentary] = useState("");
  const [email, setEmail] = useState(false);
  const [message, setMessage] = useState<{ text: string; href?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  const generate = () =>
    startTransition(async () => {
      setError(null);
      setMessage(null);
      try {
        const r = await generateStatusReportAction(projectId, { start, end, commentary, email });
        setCommentary("");
        setMessage({ text: `Report ready${email ? `; emailed to ${r.emailed} PM${r.emailed === 1 ? "" : "s"}` : ""}.`, href: `/api/projects/${projectId}/reports/${r.id}` });
      } catch (e) {
        setError(errorText(e));
      }
    });

  return (
    <div className="space-y-4">
      <div className="grid max-w-md gap-4 sm:grid-cols-2">
        <label>
          <span className={labelClass}>Period start</span>
          <input type="date" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label>
          <span className={labelClass}>Period end</span>
          <input type="date" className={inputClass} value={end} onChange={(e) => setEnd(e.target.value)} />
        </label>
      </div>
      <label className="block">
        <span className={labelClass}>Your commentary (optional, goes at the top of the report)</span>
        <textarea
          className={`${inputClass} min-h-[88px]`}
          value={commentary}
          maxLength={5000}
          placeholder="Highlights, concerns, decisions you need from the client…"
          onChange={(e) => setCommentary(e.target.value)}
        />
      </label>
      {emailOn && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} />
          Also email it to the project&apos;s PMs
        </label>
      )}
      <div className="flex items-center gap-3">
        <button type="button" className={primary} disabled={pending || !start || !end} onClick={generate}>
          {pending ? "Making the report…" : "Make report"}
        </button>
        {message && (
          <p className="text-sm text-good-700">
            {message.text}{" "}
            {message.href && (
              <a href={message.href} className="font-medium underline">
                Download
              </a>
            )}
          </p>
        )}
        {error && <p className="text-sm text-risk-600">{error}</p>}
      </div>
    </div>
  );
}

export function DeleteReportButton({ reportId }: { reportId: string }) {
  const [pending, startTransition] = useActionTransition();
  return (
    <button
      type="button"
      className="ml-3 text-sm text-slate-400 hover:text-risk-600 disabled:opacity-50"
      disabled={pending}
      onClick={async () => {
        if (!(await confirmAction("Delete this report? The evidence log entry stays."))) return;
        startTransition(async () => {
          try {
            await deleteStatusReport(reportId);
          } catch (e) {
            alert(errorText(e));
          }
        });
      }}
    >
      {pending ? "Deleting…" : "Delete"}
    </button>
  );
}
