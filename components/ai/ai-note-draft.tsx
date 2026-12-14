"use client";

import { useRef, useState } from "react";
import { ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";

type Message = { role: "system" | "user"; content: string };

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
 * "Draft with AI" under a report's note box (experimental, plan section 8),
 * and the sprint view's "Explain these numbers".
 * The model runs in the PM's browser — the same one the SRS to WBS page
 * uses, downloaded once — and writes into the box as it goes. `prepare`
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
    if (note.trim() && replaceQuestion && !window.confirm(replaceQuestion)) return;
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
      let best = "";
      // One retry: a small model sometimes answers with a list instead of a note.
      for (let attempt = 0; attempt < 2 && !stopped.current; attempt++) {
        const stream = await engine.chat.completions.create({
          messages: job.messages,
          temperature: attempt === 0 ? 0.4 : 0.7,
          max_tokens: job.maxTokens,
          stream: true,
        });
        let text = "";
        for await (const chunk of stream) {
          text += chunk.choices[0]?.delta?.content ?? "";
          onNote(text);
        }
        const clean = job.clean(text);
        if (job.looksOk(clean)) {
          best = clean;
          onNote(clean);
          setNotice({ tone: "ok", text: doneText });
          return;
        }
        if (clean) best = clean;
      }
      onNote(best);
      setNotice(
        best
          ? { tone: "warn", text: "The draft doesn't read well. Edit it, or write the note yourself." }
          : { tone: "error", text: "The draft came back empty. Try again, or write the note yourself." }
      );
    } catch (e) {
      if (!stopped.current) setNotice({ tone: "error", text: e instanceof Error ? e.message : "The AI draft failed." });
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
            className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:border-amber-300 disabled:opacity-50"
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
          <span className={`text-xs ${notice.tone === "ok" ? "text-amber-700" : notice.tone === "warn" ? "text-slate-600" : "text-red-600"}`}>{notice.text}</span>
        )}
      </div>
      <ModelProgress model={model} />
    </div>
  );
}
