"use client";

import { useRef, useState } from "react";
import { ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import { SPRINT_GOAL_SCHEMA, parseGoalAnswer, sprintGoalMessages } from "@/lib/sprint-goal-ai";

/**
 * "Suggest a goal (AI)" under a sprint's goal (experimental, plan section 8,
 * item 5). The in-browser model — the same one the other AI drafts use,
 * downloaded once — reads the sprint's task titles and offers up to three
 * one-line goals; the PM picks one, which saves it like typing it would, or
 * ignores them. Titles only: no points, people or dates.
 */
export function SprintGoalDraft({
  sprintName,
  titles,
  onUse,
  disabled,
}: {
  sprintName: string;
  titles: string[];
  onUse: (goal: string) => Promise<void>;
  disabled?: boolean;
}) {
  const { gpu, model, ensureEngine, interrupt } = useWebLlm();
  const [busy, setBusy] = useState(false);
  const [options, setOptions] = useState<string[]>([]);
  const [saving, setSaving] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const stopped = useRef(false);

  if (gpu === "checking") return null;
  if (gpu === "none") return <p className="mt-1 text-xs text-slate-400">AI suggestions need a recent Chrome or Edge with WebGPU.</p>;

  async function suggest() {
    setNotice(null);
    setOptions([]);
    setBusy(true);
    stopped.current = false;
    try {
      const engine = await ensureEngine();
      if (!engine) return;
      let lastError: unknown = null;
      // One retry: a small model sometimes returns nothing usable.
      for (let attempt = 0; attempt < 2 && !stopped.current; attempt++) {
        try {
          const reply = await engine.chat.completions.create({
            messages: sprintGoalMessages(sprintName, titles),
            temperature: attempt === 0 ? 0.6 : 0.9,
            max_tokens: 250,
            response_format: { type: "json_object", schema: JSON.stringify(SPRINT_GOAL_SCHEMA) },
          });
          setOptions(parseGoalAnswer(reply.choices[0]?.message?.content ?? "", titles));
          return;
        } catch (e) {
          lastError = e;
        }
      }
      if (!stopped.current) setNotice({ tone: "error", text: lastError instanceof Error ? lastError.message : "No usable goal came back. Try again." });
    } catch (e) {
      if (!stopped.current) setNotice({ tone: "error", text: e instanceof Error ? e.message : "The AI suggestion failed." });
    } finally {
      setBusy(false);
    }
  }

  async function use(goal: string) {
    setSaving(goal);
    setNotice(null);
    try {
      await onUse(goal);
      setOptions([]);
      setNotice({ tone: "ok", text: "Goal set. Edit it above if it needs a change." });
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "Saving the goal failed." });
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {!busy ? (
          <button
            type="button"
            disabled={disabled || titles.length === 0 || model.kind === "loading" || saving !== null}
            title={titles.length === 0 ? "Add tasks to this sprint first" : undefined}
            onClick={() => void suggest()}
            className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:border-amber-300 disabled:opacity-50"
          >
            {options.length ? "Suggest again" : "Suggest a goal (AI, experimental)"}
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
        {titles.length === 0 && <span className="text-xs text-slate-400">Add tasks to this sprint first.</span>}
        {notice && <span className={`text-xs ${notice.tone === "ok" ? "text-emerald-700" : "text-red-600"}`}>{notice.text}</span>}
      </div>
      <ModelProgress model={model} />
      {options.length > 0 && (
        <ul className="mt-2 space-y-1">
          {options.map((g) => (
            <li key={g} className="flex items-center gap-2 text-sm">
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => void use(g)}
                className="shrink-0 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:border-slate-300 disabled:opacity-50"
              >
                {saving === g ? "Saving…" : "Use"}
              </button>
              <span className="text-slate-700">{g}</span>
            </li>
          ))}
          <li className="text-xs text-amber-700">AI suggestions: pick one only if it fits, then edit it as needed.</li>
        </ul>
      )}
    </div>
  );
}
