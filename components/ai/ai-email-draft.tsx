"use client";

import { useRef, useState } from "react";
import { runNoteJob } from "@/components/ai/ai-note-draft";
import { ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import type { ClientEmail } from "@/lib/client-email-ai";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

const btn = "rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-300 disabled:opacity-50";
const field = "w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";

/**
 * A client email drafted in the browser (experimental, plan section 8, item
 * 8): the sprint report's cover email, the UAT sign-off request, a
 * milestone's delay notice. `prepare` fetches the facts and returns the
 * email (lib/client-email-ai.ts): code writes everything but one paragraph,
 * which the in-browser model writes (or nothing, when code says it all).
 * The PM edits the subject and body, then copies the email or opens it in
 * their mail app. Nothing is saved or sent by the portal.
 */
export function AiEmailDraft({
  label,
  prepare,
  disabled,
}: {
  label: string;
  prepare: () => Promise<ClientEmail | { skip: string }>;
  disabled?: boolean;
}) {
  const { gpu, model, ensureEngine, interrupt } = useWebLlm();
  const [busy, setBusy] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const stopped = useRef(false);
  const edited = useRef(false);

  if (gpu === "checking") return null;
  if (gpu === "none") return <p className="text-xs text-slate-400">AI email drafts need a recent Chrome or Edge with WebGPU.</p>;

  async function draft() {
    if (body && edited.current && !(await confirmAction("Replace your edited email with a new draft?"))) return;
    setNotice(null);
    setCopied(false);
    setBusy(true);
    stopped.current = false;
    try {
      const email = await prepare();
      if ("skip" in email) {
        setNotice({ tone: "warn", text: email.skip });
        return;
      }
      setSubject(email.subject);
      edited.current = false;
      const done = "Draft ready: check every line before you send it.";
      if (!email.paragraph) {
        setBody(email.compose(""));
        setNotice({ tone: "ok", text: done });
        return;
      }
      setBody(email.compose(""));
      const engine = await ensureEngine();
      if (!engine) return;
      const { text, ok } = await runNoteJob(engine, email.paragraph, (t) => setBody(email.compose(t)), () => stopped.current);
      setBody(email.compose(text));
      setNotice(
        ok
          ? { tone: "ok", text: done }
          : text
            ? { tone: "warn", text: "The AI paragraph doesn't read well. Edit it before you send." }
            : { tone: "error", text: "The AI paragraph came back empty: write it yourself, or try again." }
      );
    } catch (e) {
      if (!stopped.current) setNotice({ tone: "error", text: errorText(e, "The AI draft failed.") });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body ?? ""}`);
      setCopied(true);
    } catch {
      setNotice({ tone: "error", text: "Couldn't copy: select the text and copy it yourself." });
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {!busy ? (
          <button
            type="button"
            disabled={disabled || model.kind === "loading"}
            onClick={() => void draft()}
            className="rounded-md border border-warn-200 bg-warn-50 px-2.5 py-1 text-xs font-medium text-warn-800 hover:border-warn-300 disabled:opacity-50"
          >
            {body === null ? label : "Draft again"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              stopped.current = true;
              interrupt();
            }}
            className={btn}
          >
            {model.kind === "loading" ? "Loading the model…" : "Stop"}
          </button>
        )}
        {notice && !busy && (
          <span className={`text-xs ${notice.tone === "ok" ? "text-warn-700" : notice.tone === "warn" ? "text-slate-600" : "text-risk-600"}`}>{notice.text}</span>
        )}
      </div>
      <ModelProgress model={model} />
      {body !== null && (
        <div className="space-y-2 rounded-lg border border-warn-200 bg-warn-50/40 p-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Subject</span>
            <input
              className={field}
              value={subject}
              maxLength={200}
              readOnly={busy}
              onChange={(e) => {
                edited.current = true;
                setSubject(e.target.value);
              }}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">Email</span>
            <textarea
              className={`${field} min-h-[260px] font-[inherit]`}
              value={body}
              readOnly={busy}
              onChange={(e) => {
                edited.current = true;
                setCopied(false);
                setBody(e.target.value);
              }}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={btn} disabled={busy} onClick={() => void copy()}>
              {copied ? "Copied" : "Copy email"}
            </button>
            <a
              className={btn}
              aria-disabled={busy}
              href={`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
              onClick={(e) => busy && e.preventDefault()}
            >
              Open in email app
            </a>
            <span className="text-xs text-slate-500">The portal doesn&apos;t send or keep this email. Add the client&apos;s address in your mail app.</span>
          </div>
        </div>
      )}
    </div>
  );
}
