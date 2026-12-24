"use client";

import { useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { AI_MODELS, ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import { runNoteJob } from "@/components/ai/ai-note-draft";
import { cleanExplanation, explainCacheKey, explainMessages, looksLikeExplanation, toExplainFacts, type ExplainFacts, type ExplainItem } from "@/lib/checklist-explain-ai";
import { errorText } from "@/lib/user-error";

const btn = "rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

/**
 * "Explain" on a checklist item linked to QMS criteria (experimental, plan
 * section 8, item 10): what the item means and what evidence it needs. The
 * criteria, expected evidence, the QMS manager's guidance and how the item
 * counts come straight from code; the in-browser model adds a short
 * "in plain words" paragraph on request, checked by
 * lib/checklist-explain-ai.ts and kept in this browser so the next look is
 * instant. Nothing is sent to the server or saved on the item.
 */
/** The "Explain" pill in the item's badge row; the row owner shows <ChecklistExplainPanel> below the row when it's open. */
export function ExplainToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:border-amber-300"
    >
      {open ? "Hide explanation" : "Explain"}
    </button>
  );
}

function readCache(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeCache(key: string, text: string) {
  try {
    window.localStorage.setItem(key, text);
  } catch {
    // Private mode or full storage: the explanation still shows, it just isn't kept.
  }
}

/**
 * The explanation, full width under the item's row (mounted only when
 * opened, so the model's code loads only then): the QMS facts on the left,
 * the AI paragraph on the right.
 */
export function ChecklistExplainPanel({ item }: { item: ExplainItem }) {
  const facts = useMemo(() => toExplainFacts(item), [item]);
  return (
    <div className="grid gap-4 rounded-lg border border-amber-200 bg-amber-50/40 p-4 text-xs text-slate-700 md:grid-cols-2">
      <FactsBlock facts={facts} />
      <PlainWords facts={facts} />
    </div>
  );
}

function FactsBlock({ facts }: { facts: ExplainFacts }) {
  return (
    <div className="space-y-2">
      <p className="font-semibold text-slate-800">What the QMS asks for</p>
      {facts.criteria.map((c) => (
        <p key={c.id}>
          <span className="font-semibold text-teal-700">QMS {c.id}</span> {c.text}. <span className="text-slate-500">Evidence:</span> {c.evidence}.
        </p>
      ))}
      {facts.guidance.length > 0 && (
        <div>
          <p className="text-slate-500">QMS guidance</p>
          <ul className="ml-4 list-disc space-y-0.5">{facts.guidance.flatMap((g) => g.steps.map((s) => <li key={`${g.topic}-${s}`}>{s}</li>))}</ul>
        </div>
      )}
      <p>
        <span className="text-slate-500">How it counts:</span> {facts.counts}
      </p>
      {facts.autoRule && (
        <p>
          <span className="text-slate-500">The portal ticks it by itself when it sees:</span> {facts.autoRule}.
        </p>
      )}
    </div>
  );
}

function PlainWords({ facts }: { facts: ExplainFacts }) {
  const { gpu, modelId, setModelId, cached, model, ensureEngine, interrupt } = useWebLlm();
  const key = explainCacheKey(modelId, facts);
  const [result, setResult] = useState<{ key: string; text: string } | null>(() => {
    const text = readCache(key);
    return text ? { key, text } : null;
  });
  const [streaming, setStreaming] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "warn" | "error"; text: string } | null>(null);
  const stopped = useRef(false);

  // A different model has its own cached text, or none yet.
  const shown = result?.key === key ? result.text : readCache(key);

  if (gpu === "checking") return null;

  async function explain() {
    setNotice(null);
    setStreaming("");
    setBusy(true);
    stopped.current = false;
    try {
      const engine = await ensureEngine();
      if (!engine) return;
      const job = { messages: explainMessages(facts), clean: (t: string) => cleanExplanation(t, facts), looksOk: looksLikeExplanation, maxTokens: 220 };
      const { text, ok } = await runNoteJob(engine, job, setStreaming, () => stopped.current);
      if (stopped.current) return;
      if (ok) {
        writeCache(key, text);
        setResult({ key, text });
      } else if (text) {
        setResult({ key, text });
        setNotice({ tone: "warn", text: "This one came out thin. Read the QMS text above, or try again." });
      } else {
        setNotice({ tone: "error", text: "Nothing usable came back. Read the QMS text above, or try again." });
      }
    } catch (e) {
      if (!stopped.current) setNotice({ tone: "error", text: errorText(e, "The explanation failed.") });
    } finally {
      setStreaming("");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 border-t border-amber-200 pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0">
      <p className="font-semibold text-amber-800">In plain words (AI, experimental)</p>
      {gpu === "none" ? (
        <p className="text-slate-500">This needs a recent Chrome or Edge with WebGPU.</p>
      ) : (
        <>
          {busy && streaming ? <p className="text-slate-400">{streaming}</p> : shown && <p className="text-slate-800">{shown}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {!busy ? (
              <button type="button" className={btn} disabled={model.kind === "loading"} onClick={() => void explain()}>
                {shown ? "Explain again" : "Explain in plain words"}
              </button>
            ) : (
              <button
                type="button"
                className={btn}
                onClick={() => {
                  stopped.current = true;
                  interrupt();
                }}
              >
                {model.kind === "loading" ? "Loading the model…" : "Stop"}
              </button>
            )}
            <select
              value={modelId}
              disabled={busy || model.kind === "loading"}
              onChange={(e) => setModelId(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
              aria-label="AI model"
            >
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            {!shown && cached !== null && (
              <span className="text-slate-500">{cached ? "Downloaded in this browser." : "Not downloaded yet: the first explanation downloads it."}</span>
            )}
          </div>
          {shown && !busy && <p className="text-slate-500">Written by AI from the QMS text above, on this computer. The QMS text is what the audit checks.</p>}
          {notice && !busy && <p className={clsx(notice.tone === "warn" ? "text-slate-600" : "text-risk-600")}>{notice.text}</p>}
          <ModelProgress model={model} />
        </>
      )}
    </div>
  );
}
