"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { AiEmailDraft } from "@/components/ai/ai-email-draft";
import { sprintCoverEmail, uatSignoffEmail, type EmailContext } from "@/lib/client-email-ai";
import { deleteProjectReport, generateCpiReportAction, generateSprintReportAction, generateUatReportAction, sprintNoteFactsAction, uatNoteFactsAction } from "./report-actions";
import { SprintNoteDraft } from "./sprint-note-draft";
import { UatNoteDraft } from "./uat-note-draft";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";
const primary = "rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50";

type Result = { text: string; href?: string } | null;

function useMaker(projectId: string) {
  const [message, setMessage] = useState<Result>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const run = (make: () => Promise<{ id: string }>, after?: () => void) =>
    startTransition(async () => {
      setError(null);
      setMessage(null);
      try {
        const r = await make();
        after?.();
        setMessage({ text: "Report ready.", href: `/api/projects/${projectId}/project-reports/${r.id}` });
      } catch (e) {
        setError(errorText(e));
      }
    });
  return { message, error, pending, run };
}

function Outcome({ message, error }: { message: Result; error: string | null }) {
  return (
    <>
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
    </>
  );
}

/** The AI client email, set apart from the report form it's drafted from. */
function ClientEmail({ hint, children }: { hint: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <p className="text-xs font-semibold text-slate-700">Client email</p>
      <p className="mb-2.5 mt-0.5 text-xs text-slate-500">{hint}</p>
      {children}
    </div>
  );
}

export type SprintOption = { id: string; name: string; state: "Draft" | "Open" | "Closed" };

export function SprintReportForm({
  projectId,
  sprints,
  defaultSprintId,
  aiDraft = false,
  emailCtx = null,
}: {
  projectId: string;
  sprints: SprintOption[];
  defaultSprintId: string;
  /** Show "Draft with AI" and the AI cover email (the project's PM or Super Admin, with the AI assistant on). */
  aiDraft?: boolean;
  emailCtx?: EmailContext | null;
}) {
  const [sprintId, setSprintId] = useState(defaultSprintId);
  const [pmNote, setPmNote] = useState("");
  const [feedback, setFeedback] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  // The link of the report just made (the form clears), for its cover email.
  const [madeLink, setMadeLink] = useState("");
  const { message, error, pending, run } = useMaker(projectId);
  const chosen = sprints.find((s) => s.id === sprintId);

  return (
    <div className="space-y-4">
      <label className="block max-w-sm">
        <span className={labelClass}>Sprint</span>
        <select className={inputClass} value={sprintId} onChange={(e) => setSprintId(e.target.value)}>
          {sprints.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.state.toLowerCase()})
            </option>
          ))}
        </select>
      </label>
      {chosen?.state === "Draft" && <p className="text-xs text-slate-500">This sprint hasn&apos;t started, so the report is its plan only.</p>}
      <div>
        <label className="block">
          <span className={labelClass}>Your note (optional, follows the review summary)</span>
          <textarea className={`${inputClass} min-h-[88px]`} value={pmNote} maxLength={3000} onChange={(e) => setPmNote(e.target.value)} />
        </label>
        {aiDraft && <SprintNoteDraft projectId={projectId} sprintId={sprintId} note={pmNote} onNote={setPmNote} disabled={pending} />}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Client feedback (optional)</span>
          <textarea className={`${inputClass} min-h-[72px]`} value={feedback} maxLength={3000} onChange={(e) => setFeedback(e.target.value)} />
        </label>
        <label className="block">
          <span className={labelClass}>Sprint review meeting link (optional)</span>
          <input className={inputClass} value={meetingLink} maxLength={500} placeholder="https://…" onChange={(e) => setMeetingLink(e.target.value)} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={primary}
          disabled={pending || !sprintId}
          onClick={() =>
            run(
              () => generateSprintReportAction(projectId, { sprintId, pmNote, feedback, meetingLink }),
              () => {
                setMadeLink(meetingLink);
                setPmNote("");
                setFeedback("");
                setMeetingLink("");
              }
            )
          }
        >
          {pending ? "Making the report…" : "Make sprint report"}
        </button>
        <Outcome message={message} error={error} />
      </div>
      {aiDraft && emailCtx && (
        <ClientEmail hint="A cover email to send with the report, from the chosen sprint's figures.">
          {/* Keyed by sprint: another sprint's email mustn't stay on screen. */}
          <AiEmailDraft
            key={sprintId}
            label="Draft cover email (AI, experimental)"
            disabled={pending || !sprintId}
            prepare={async () => sprintCoverEmail(await sprintNoteFactsAction(projectId, sprintId), emailCtx, meetingLink || madeLink)}
          />
        </ClientEmail>
      )}
    </div>
  );
}

export function UatReportForm({
  projectId,
  releases,
  aiDraft = false,
  emailCtx = null,
}: {
  projectId: string;
  releases: { id: string; label: string }[];
  /** Show "Draft with AI" and the AI sign-off email (the project's PM or Super Admin, with the AI assistant on). */
  aiDraft?: boolean;
  emailCtx?: EmailContext | null;
}) {
  const [releaseId, setReleaseId] = useState("");
  const [pmNote, setPmNote] = useState("");
  const { message, error, pending, run } = useMaker(projectId);
  return (
    <div className="space-y-4">
      <label className="block max-w-sm">
        <span className={labelClass}>Scope</span>
        <select className={inputClass} value={releaseId} onChange={(e) => setReleaseId(e.target.value)}>
          <option value="">All releases</option>
          {releases.map((r) => (
            <option key={r.id} value={r.id}>
              Release {r.label}
            </option>
          ))}
        </select>
      </label>
      <div>
        <label className="block">
          <span className={labelClass}>Blockers and risks (optional, follows the open blockers)</span>
          <textarea className={`${inputClass} min-h-[88px]`} value={pmNote} maxLength={3000} onChange={(e) => setPmNote(e.target.value)} />
        </label>
        {aiDraft && <UatNoteDraft projectId={projectId} releaseId={releaseId || null} note={pmNote} onNote={setPmNote} disabled={pending} />}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={primary}
          disabled={pending}
          onClick={() => run(() => generateUatReportAction(projectId, { releaseId: releaseId || null, pmNote }), () => setPmNote(""))}
        >
          {pending ? "Making the report…" : "Make UAT report"}
        </button>
        <Outcome message={message} error={error} />
      </div>
      {aiDraft && emailCtx && (
        <ClientEmail hint="An email asking the client for UAT sign-off, or saying what's left first, for the chosen scope.">
          <AiEmailDraft
            key={releaseId}
            label="Draft sign-off email (AI, experimental)"
            disabled={pending}
            prepare={async () => uatSignoffEmail(await uatNoteFactsAction(projectId, releaseId || null), emailCtx) ?? { skip: "No UAT test cases yet: there's nothing to ask sign-off for." }}
          />
        </ClientEmail>
      )}
    </div>
  );
}

export function CpiReportButton({ projectId }: { projectId: string }) {
  const { message, error, pending, run } = useMaker(projectId);
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={primary} disabled={pending} onClick={() => run(() => generateCpiReportAction(projectId))}>
        {pending ? "Making the report…" : "Make CPI report"}
      </button>
      <Outcome message={message} error={error} />
    </div>
  );
}

export function DeleteProjectReportButton({ reportId }: { reportId: string }) {
  const [pending, startTransition] = useActionTransition();
  return (
    <button
      type="button"
      className="ml-3 text-sm text-slate-400 hover:text-risk-600 disabled:opacity-50"
      disabled={pending}
      onClick={async () => {
        if (!(await confirmAction("Delete this report?"))) return;
        startTransition(async () => {
          try {
            await deleteProjectReport(reportId);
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
