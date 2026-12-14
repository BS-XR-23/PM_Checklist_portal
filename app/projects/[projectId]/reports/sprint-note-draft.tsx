"use client";

import { useRef, useState } from "react";
import { ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import { cleanSprintNote, sprintNoteMessages } from "@/lib/sprint-note-ai";
import { sprintNoteFactsAction } from "./report-actions";

/**
 * "Draft with AI" for the sprint report's PM note (experimental, plan
 * section 8). The model runs in the PM's browser — the same one the SRS to
 * WBS page uses, downloaded once — and writes into the note box as it goes.
 * The PM edits the draft before making the report.
 */
export function SprintNoteDraft({
  projectId,
  sprintId,
  note,
  onNote,
  disabled,
}: {
  projectId: string;
  sprintId: string;
  note: string;
  onNote: (text: string) => void;
  disabled?: boolean;
}) {
  const { gpu, model, ensureEngine, interrupt } = useWebLlm();
  const [busy, setBusy] = useState(false);
  const [drafted, setDrafted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stopped = useRef(false);

  if (gpu === "checking") return null;
  if (gpu === "none") return <p className="mt-1 text-xs text-slate-400">AI draft needs a recent Chrome or Edge with WebGPU.</p>;

  async function draft() {
    if (note.trim() && !window.confirm("Replace your note with an AI draft?")) return;
    setError(null);
    setDrafted(false);
    setBusy(true);
    stopped.current = false;
    try {
      const engine = await ensureEngine();
      if (!engine) return;
      const facts = await sprintNoteFactsAction(projectId, sprintId);
      const stream = await engine.chat.completions.create({
        messages: sprintNoteMessages(facts),
        temperature: 0.4,
        max_tokens: 450,
        stream: true,
      });
      let text = "";
      for await (const chunk of stream) {
        text += chunk.choices[0]?.delta?.content ?? "";
        onNote(text);
      }
      const clean = cleanSprintNote(text);
      onNote(clean);
      if (!clean) setError("The draft came back empty. Try again, or write the note yourself.");
      else setDrafted(true);
    } catch (e) {
      if (!stopped.current) setError(e instanceof Error ? e.message : "The AI draft failed.");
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
            disabled={disabled || !sprintId || model.kind === "loading"}
            onClick={() => void draft()}
            className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:border-amber-300 disabled:opacity-50"
          >
            Draft with AI (experimental)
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
        {drafted && !busy && <span className="text-xs text-amber-700">AI draft: check every sentence before you make the report.</span>}
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
      <ModelProgress model={model} />
    </div>
  );
}
