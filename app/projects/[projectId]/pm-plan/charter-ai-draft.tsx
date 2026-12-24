"use client";

import { useRef, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { AI_MODELS, ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import {
  CHARTER_DRAFT_FIELDS,
  CHARTER_SCHEMA,
  MAX_BRIEF_CHARS,
  charterMessages,
  draftHtml,
  draftSize,
  parseCharterAnswer,
  type CharterDraft,
  type CharterDraftField,
  type DraftLine,
} from "@/lib/pm-plan-ai";
import { applyCharterDraft } from "./pmplan-actions";
import { errorText } from "@/lib/user-error";

const btn = "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
type Choice = "skip" | "replace" | "add";

/**
 * "Draft from a brief (AI, experimental)" on the PM Plan's Charter (plan
 * section 8). The PM pastes a brief; the in-browser model, the same one the
 * other AI drafts use, drafts the objective, scope in and out, success
 * criteria and assumptions. Code flags lines the brief doesn't support
 * (lib/pm-plan-ai.ts) and they start unticked. The PM edits the lines and
 * picks, per field, fill, add below or replace; nothing is saved until Save.
 * `filled` says which fields already have text.
 */
export function CharterAiDraft({ projectId, projectName, filled }: { projectId: string; projectName: string; filled: Record<CharterDraftField, boolean> }) {
  const [open, setOpen] = useState(false);
  // The panel (and the model's code) loads only when opened.
  if (!open)
    return (
      <div className="mb-3">
        <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-amber-700 hover:text-amber-800">
          Draft from a brief (AI, experimental)
        </button>
      </div>
    );
  return <DraftPanel projectId={projectId} projectName={projectName} filled={filled} onClose={() => setOpen(false)} />;
}

function DraftPanel({ projectId, projectName, filled, onClose }: { projectId: string; projectName: string; filled: Record<CharterDraftField, boolean>; onClose: () => void }) {
  const { gpu, modelId, setModelId, cached, model, ensureEngine, interrupt } = useWebLlm();
  const [brief, setBrief] = useState("");
  const [draft, setDraft] = useState<CharterDraft | null>(null);
  const [choice, setChoice] = useState<Record<CharterDraftField, Choice>>(
    () => Object.fromEntries(CHARTER_DRAFT_FIELDS.map((d) => [d.field, filled[d.field] ? "skip" : "replace"])) as Record<CharterDraftField, Choice>
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [saving, startSaving] = useActionTransition();
  const stopped = useRef(false);

  if (gpu === "checking") return null;

  async function run() {
    setNotice(null);
    setBusy(true);
    stopped.current = false;
    try {
      const engine = await ensureEngine();
      if (!engine) return;
      const messages = charterMessages(brief, projectName);
      let best: ReturnType<typeof parseCharterAnswer> | null = null;
      // One retry: an answer that isn't JSON, or has no lines.
      for (let attempt = 0; attempt < 2 && !stopped.current; attempt++) {
        try {
          const reply = await engine.chat.completions.create({
            messages,
            temperature: attempt === 0 ? 0.3 : 0.6,
            max_tokens: 900,
            response_format: { type: "json_object", schema: JSON.stringify(CHARTER_SCHEMA) },
          });
          const got = parseCharterAnswer(reply.choices[0]?.message?.content ?? "", brief);
          if (!best || draftSize(got.draft) > draftSize(best.draft)) best = got;
          if (draftSize(got.draft) > 0) break;
        } catch {
          // tried again below
        }
      }
      if (stopped.current && !best) return;
      if (!best || draftSize(best.draft) === 0) {
        setNotice({ tone: "error", text: "The AI didn't return a usable draft. Try again, or add more detail to the brief." });
        return;
      }
      setDraft(best.draft);
      const flagged = CHARTER_DRAFT_FIELDS.reduce((n, d) => n + best!.draft[d.field].filter((l) => !l.include).length, 0);
      setNotice({
        tone: "ok",
        text: [
          "AI draft: check every line before you save.",
          flagged ? `${flagged} line${flagged === 1 ? "" : "s"} the brief doesn't clearly support start unticked.` : "",
          best.dropped ? `${best.dropped} line${best.dropped === 1 ? "" : "s"} copied from the AI's example ${best.dropped === 1 ? "was" : "were"} left out.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
    } catch (e) {
      if (!stopped.current) setNotice({ tone: "error", text: errorText(e, "The AI draft failed.") });
    } finally {
      setBusy(false);
    }
  }

  const updateLine = (field: CharterDraftField, key: string, patch: Partial<DraftLine>) =>
    setDraft((d) => (d ? { ...d, [field]: d[field].map((l) => (l.key === key ? { ...l, ...patch } : l)) } : d));
  const addLine = (field: CharterDraftField) =>
    setDraft((d) => (d ? { ...d, [field]: [...d[field], { key: `${field}:new:${Date.now()}`, text: "", flags: [], include: true }] } : d));

  const parts = draft
    ? CHARTER_DRAFT_FIELDS.filter((d) => choice[d.field] !== "skip")
        .map((d) => ({ field: d.field, html: draftHtml(d.field, draft[d.field]), mode: choice[d.field] }))
        .filter((p) => p.html)
    : [];

  const save = () =>
    startSaving(async () => {
      try {
        const n = await applyCharterDraft(projectId, parts);
        setNotice({ tone: "ok", text: `Saved ${n} field${n === 1 ? "" : "s"} to the charter.` });
        // The charter's editors keep their own copy of the text, so reload to show it.
        window.location.reload();
      } catch (e) {
        setNotice({ tone: "error", text: errorText(e, "Saving failed.") });
      }
    });

  return (
    <div className="mb-4 space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-800">Draft the charter from a brief (AI, experimental)</p>
          <p className="text-xs text-slate-600">
            Paste the RFP summary, proposal, kickoff notes or the client&apos;s email. The model runs on this computer; nothing is sent anywhere. It drafts the objective, scope, success
            criteria and assumptions. Timeline, budget and PM authority come from the contract, so it leaves those alone.
          </p>
        </div>
        <button type="button" onClick={onClose} disabled={busy || saving} className="text-xs text-slate-500 hover:text-slate-700 shrink-0">
          Close
        </button>
      </div>

      {gpu === "none" ? (
        <p className="text-xs text-slate-500">Drafting with AI needs a recent Chrome or Edge with WebGPU.</p>
      ) : (
        <>
          <div>
            <label htmlFor="charter-brief" className="block text-xs font-medium text-slate-600 mb-1">
              Brief
            </label>
            <textarea
              id="charter-brief"
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              disabled={busy}
              rows={6}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400"
              placeholder="What the client wants built, for whom, by when, what's excluded, and what the project depends on."
            />
            <p className={`text-xs ${brief.length > MAX_BRIEF_CHARS ? "text-amber-700" : "text-slate-400"}`}>
              {brief.length.toLocaleString("en-US")} / {MAX_BRIEF_CHARS.toLocaleString("en-US")} characters
              {brief.length > MAX_BRIEF_CHARS && ": only the first part is read. Paste the parts about scope, goals and constraints."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!busy ? (
              <button
                type="button"
                disabled={brief.trim().length < 40 || model.kind === "loading" || saving}
                onClick={() => void run()}
                className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-800 hover:border-amber-400 disabled:opacity-50"
              >
                {draft ? "Draft again" : "Draft"}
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
                Stop
              </button>
            )}
            <select
              value={modelId}
              disabled={busy || model.kind === "loading"}
              onChange={(e) => setModelId(e.target.value)}
              className="min-w-0 max-w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700"
              aria-label="AI model"
            >
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-500">{cached === null ? "" : cached ? "Downloaded in this browser." : "Not downloaded yet: the first draft downloads it."}</span>
          </div>
          <ModelProgress model={model} />
          {busy && model.kind !== "loading" && <p className="text-xs text-amber-800">Drafting…</p>}
        </>
      )}

      {notice && <p className={`text-xs ${notice.tone === "error" ? "text-risk-600" : "text-slate-700"}`}>{notice.text}</p>}

      {draft && (
        <div className="space-y-3">
          {CHARTER_DRAFT_FIELDS.map((d) => {
            const rows = draft[d.field];
            const c = choice[d.field];
            return (
              <div key={d.field} role="group" aria-label={d.label} className="rounded-md border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <p className="text-sm font-medium text-slate-800">{d.label}</p>
                  {filled[d.field] ? (
                    <select
                      value={c}
                      onChange={(e) => setChoice((x) => ({ ...x, [d.field]: e.target.value as Choice }))}
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
                      aria-label={`What to do with ${d.label}`}
                    >
                      <option value="skip">Keep what&apos;s written</option>
                      <option value="add">Add below what&apos;s written</option>
                      <option value="replace">Replace what&apos;s written</option>
                    </select>
                  ) : (
                    <label className="flex items-center gap-1.5 text-xs text-slate-700">
                      <input type="checkbox" checked={c === "replace"} onChange={(e) => setChoice((x) => ({ ...x, [d.field]: e.target.checked ? "replace" : "skip" }))} />
                      Fill this field (empty now)
                    </label>
                  )}
                </div>
                {rows.length === 0 ? (
                  <p className="text-xs text-slate-400">Nothing drafted{d.field === "charterScopeOut" ? ": the brief doesn't say what's excluded." : "."}</p>
                ) : (
                  <ul className="space-y-1.5">
                    {rows.map((l) => (
                      <li key={l.key} className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-2"
                          checked={l.include}
                          onChange={(e) => updateLine(d.field, l.key, { include: e.target.checked })}
                          aria-label={`Use this line in ${d.label}`}
                        />
                        <div className="min-w-0 flex-1">
                          {d.list ? (
                            <input
                              type="text"
                              value={l.text}
                              onChange={(e) => updateLine(d.field, l.key, { text: e.target.value })}
                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                              aria-label={`${d.label} line`}
                            />
                          ) : (
                            <textarea
                              value={l.text}
                              onChange={(e) => updateLine(d.field, l.key, { text: e.target.value })}
                              rows={3}
                              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                              aria-label={d.label}
                            />
                          )}
                          {l.flags.map((f) => (
                            <p key={f} className="text-xs text-amber-700">
                              {f}
                            </p>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {d.list && (
                  <button type="button" onClick={() => addLine(d.field)} className="mt-1.5 text-xs font-medium text-slate-600 hover:text-slate-800">
                    + Add a line
                  </button>
                )}
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving || busy || parts.length === 0}
              onClick={save}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? "Saving…" : `Save to the charter${parts.length ? ` (${parts.length} field${parts.length === 1 ? "" : "s"})` : ""}`}
            </button>
            <span className="text-xs text-slate-500">{parts.length === 0 ? "Tick lines and choose a field to fill." : "You can still edit everything in the charter afterwards."}</span>
          </div>
        </div>
      )}
    </div>
  );
}
