"use client";

import { useRef, useState } from "react";
import { AI_MODELS, ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import { MAX_NOTES_CHARS, MEETING_SCHEMA, chunkNotes, meetingMessages, mergeMeetingDrafts, parseMeetingAnswer, uncoveredText, type AiMeetingDraft } from "@/lib/meeting-notes-ai";
import { errorText } from "@/lib/user-error";

/**
 * "Read with AI" in the Import meeting notes dialog (experimental, plan
 * section 8, item 7), for minutes written freely, without Action:/Decision:/
 * Risk: lines. The in-browser model — the same one the other AI drafts use,
 * downloaded once — lists the items part by part, then takes a second look
 * at lines that read like an item but that it skipped. Code checks every
 * item against the notes (lib/meeting-notes-ai.ts) and hands the rows to the
 * dialog's review table; nothing is saved until the PM saves there.
 */
export function MeetingNotesAi({
  text,
  meetingDate,
  people,
  onRows,
  onBusy,
}: {
  text: string;
  meetingDate: string;
  people: { id: string; name: string }[];
  onRows: (rows: AiMeetingDraft[]) => void;
  onBusy: (busy: boolean) => void;
}) {
  const { gpu, modelId, setModelId, cached, model, ensureEngine, interrupt } = useWebLlm();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stopped = useRef(false);

  if (gpu === "checking") return null;
  if (gpu === "none") return <p className="text-xs text-slate-400">Reading notes with AI needs a recent Chrome or Edge with WebGPU.</p>;

  const busyState = (b: boolean) => {
    setBusy(b);
    onBusy(b);
  };

  async function run() {
    setError(null);
    setStatus(null);
    busyState(true);
    stopped.current = false;
    const meeting = new Date(`${meetingDate}T00:00:00`);
    try {
      const engine = await ensureEngine();
      if (!engine) return;
      const ask = async (notes: string, temperature: number) => {
        const reply = await engine.chat.completions.create({
          messages: meetingMessages(notes),
          temperature,
          max_tokens: 1500,
          response_format: { type: "json_object", schema: JSON.stringify(MEETING_SCHEMA) },
        });
        return reply.choices[0]?.message?.content ?? "";
      };
      const chunks = chunkNotes(text);
      const perChunk: AiMeetingDraft[][] = [];
      let failed = 0;
      for (let i = 0; i < chunks.length && !stopped.current; i++) {
        const chunk = chunks[i];
        setStatus(chunks.length > 1 ? `Reading part ${i + 1} of ${chunks.length}…` : "Reading the notes…");
        let rows: AiMeetingDraft[] | null = null;
        // One retry: a small model sometimes returns nothing usable.
        for (let attempt = 0; attempt < 2 && !rows && !stopped.current; attempt++) {
          try {
            rows = parseMeetingAnswer(await ask(chunk, attempt === 0 ? 0.3 : 0.6), chunk, meeting, people);
          } catch {
            rows = null;
          }
        }
        if (!rows) {
          failed++;
          continue;
        }
        perChunk.push(rows);
        // A second look at lines that read like an item but no item quotes.
        const rest = stopped.current ? "" : uncoveredText(chunk, rows);
        if (rest) {
          setStatus(chunks.length > 1 ? `Second look at part ${i + 1} of ${chunks.length}…` : "Taking a second look…");
          try {
            perChunk.push(parseMeetingAnswer(await ask(rest, 0.3), chunk, meeting, people));
          } catch {
            // The first pass's items stand.
          }
        }
      }
      if (stopped.current && perChunk.length === 0) return;
      const merged = mergeMeetingDrafts(perChunk, text);
      onRows(merged);
      if (merged.length === 0) setError(failed ? "The model didn't return anything usable. Try again." : "No action items, decisions or risks found.");
      else if (failed) setError(`${failed} part${failed === 1 ? "" : "s"} of the notes couldn't be read: check against the notes, or try again.`);
    } catch (e) {
      if (!stopped.current) setError(errorText(e, "Reading the notes with AI failed."));
    } finally {
      setStatus(null);
      busyState(false);
    }
  }

  return (
    <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {!busy ? (
          <button
            type="button"
            disabled={!text.trim() || model.kind === "loading"}
            onClick={() => void run()}
            className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-800 hover:border-amber-400 disabled:opacity-50"
          >
            Read with AI (experimental)
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              stopped.current = true;
              interrupt();
            }}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Stop
          </button>
        )}
        <select
          value={modelId}
          disabled={busy || model.kind === "loading"}
          onChange={(e) => setModelId(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700"
          aria-label="AI model"
        >
          {AI_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <span className="text-xs text-slate-500">{cached === null ? "" : cached ? "Downloaded in this browser." : "Not downloaded yet: the first run downloads it."}</span>
      </div>
      <p className="text-xs text-slate-600">
        For notes written freely. The model runs on this computer; nothing is sent anywhere. Owners and due dates are kept only when the notes say them, and items it can&apos;t find in
        the notes start unticked. Check every row.
        {text.length > MAX_NOTES_CHARS && ` Only the first ${MAX_NOTES_CHARS.toLocaleString("en-US")} characters are read.`}
      </p>
      <ModelProgress model={model} />
      {status && model.kind !== "loading" && <p className="text-xs text-amber-800">{status}</p>}
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
}
