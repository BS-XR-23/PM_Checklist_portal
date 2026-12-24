"use client";

import { useRef, useState } from "react";
import type { WebWorkerMLCEngine } from "@mlc-ai/web-llm";
import { ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

type Message = { role: "system" | "user" | "assistant"; content: string };

/** One draft: the prompt, and how to clean and check what comes back. */
export type NoteJob = {
  messages: Message[];
  /** Makes the raw text safe for the note (drops what the model mustn't say). */
  clean: (text: string) => string;
  /** Whether the cleaned text reads as a note; if not, the draft is tried once more. */
  looksOk: (text: string) => boolean;
  maxTokens: number;
};

/**
 * Runs one draft: streams the text to `onText` as it comes, then cleans it;
 * if the cleaned text doesn't pass `looksOk`, tries once more (a small model
 * sometimes answers with a list instead of a note). Returns the best cleaned
 * text and whether it passed. Shared by the notes and the client emails
 * (ai-email-draft.tsx).
 */
export async function runNoteJob(engine: WebWorkerMLCEngine, job: NoteJob, onText: (text: string) => void, stopped: () => boolean): Promise<{ text: string; ok: boolean }> {
  let best = "";
  for (let attempt = 0; attempt < 2 && !stopped(); attempt++) {
    const stream = await engine.chat.completions.create({
      messages: job.messages,
      temperature: attempt === 0 ? 0.4 : 0.7,
      max_tokens: job.maxTokens,
      stream: true,
    });
    let text = "";
    for await (const chunk of stream) {
      text += chunk.choices[0]?.delta?.content ?? "";
      onText(text);
    }
    const clean = job.clean(text);
    if (job.looksOk(clean)) return { text: clean, ok: true };
    if (clean) best = clean;
  }
  return { text: best, ok: false };
}

/**
 * "Draft with AI" under a report's note box (experimental, plan section 8),
 * and the sprint view's "Explain these numbers".
 * The model runs in the PM's browser — the same one the other AI
 * drafts use, downloaded once — and writes into the box as it goes. `prepare`
 * fetches the facts and builds the prompt, or says why there's nothing to
 * draft. The PM edits the draft before making the report.
 */
export function AiNoteDraft({
  note,
  onNote,
  prepare,
  disabled,
  label = "Draft with AI (experimental)",
  replaceQuestion = "Replace your note with an AI draft?",
  doneText = "AI draft: check every sentence before you make the report.",
}: {
  note: string;
  onNote: (text: string) => void;
  prepare: () => Promise<NoteJob | { skip: string }>;
  disabled?: boolean;
  label?: string;
  /** Asked before overwriting text already there; null to overwrite without asking. */
  replaceQuestion?: string | null;
  doneText?: string;
}) {
  const { gpu, model, ensureEngine, interrupt } = useWebLlm();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const stopped = useRef(false);

  if (gpu === "checking") return null;
  if (gpu === "none") return <p className="mt-1 text-xs text-slate-400">AI draft needs a recent Chrome or Edge with WebGPU.</p>;

  async function draft() {
    if (note.trim() && replaceQuestion && !(await confirmAction(replaceQuestion))) return;
    setNotice(null);
    setBusy(true);
    stopped.current = false;
    try {
      const engine = await ensureEngine();
      if (!engine) return;
      const job = await prepare();
      if ("skip" in job) {
        setNotice({ tone: "warn", text: job.skip });
        return;
      }
      const { text: best, ok } = await runNoteJob(engine, job, onNote, () => stopped.current);
      onNote(best);
      if (ok) {
        setNotice({ tone: "ok", text: doneText });
        return;
      }
      setNotice(
        best
          ? { tone: "warn", text: "The draft doesn't read well. Edit it, or write the note yourself." }
          : { tone: "error", text: "The draft came back empty. Try again, or write the note yourself." }
      );
    } catch (e) {
      if (!stopped.current) setNotice({ tone: "error", text: errorText(e, "The AI draft failed.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-center gap-2">
        {!busy ? (
          <button
            type="button"
            disabled={disabled || model.kind === "loading"}
            onClick={() => void draft()}
            className="rounded-md border border-warn-200 bg-warn-50 px-2.5 py-1 text-xs font-medium text-warn-800 hover:border-warn-300 disabled:opacity-50"
          >
            {label}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              stopped.current = true;
              interrupt();
            }}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-300"
          >
            {model.kind === "loading" ? "Loading the model…" : "Stop"}
          </button>
        )}
        {notice && !busy && (
          <span className={`text-xs ${notice.tone === "ok" ? "text-warn-700" : notice.tone === "warn" ? "text-slate-600" : "text-risk-600"}`}>{notice.text}</span>
        )}
      </div>
      <ModelProgress model={model} />
    </div>
  );
}
