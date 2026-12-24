"use client";

import { useRef, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { AI_MODELS, ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import {
  CR_IMPACT_SCHEMA,
  DEFAULT_SIZE_DAYS,
  MAX_REQUEST_CHARS,
  SIZES,
  alsoCheck,
  crImpactMessages,
  impactManDays,
  impactText,
  looksLikeImpact,
  parseImpactAnswer,
  pickCandidates,
  withImpact,
  type ImpactRow,
  type Size,
  type SizeDays,
} from "@/lib/cr-impact-ai";
import { crImpactTasksAction, updateChangeRequest } from "./cr-actions";
import { errorText } from "@/lib/user-error";

const cell = "rounded-md border border-slate-300 bg-white px-2 py-1 text-sm";
const btn = "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const round = (n: number) => Math.round(n * 100) / 100;

/**
 * "Check WBS impact (AI)" on a change request (experimental, plan section 8,
 * item 9). The in-browser model reads the request with the WBS items most
 * likely involved and lists the affected ones and any new work, sized S/M/L;
 * code checks the list (lib/cr-impact-ai.ts) and adds the items it thinks
 * the model missed, unticked. The PM reviews every row; saving sets the CR's
 * man-days planned and adds the list to its description, the same as typing
 * them in Edit.
 */
type CrRef = { id: string; crCode: string; title: string; description: string | null };

export function CrImpactDraft({ projectId, cr }: { projectId: string; cr: CrRef }) {
  const [open, setOpen] = useState(false);
  // The panel (and the model's code) loads only when opened, not for every CR on the page.
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1.5 text-xs font-medium text-teal-700 hover:text-teal-800">
        Check WBS impact (AI, experimental)
      </button>
    );
  return <ImpactPanel projectId={projectId} cr={cr} onClose={() => setOpen(false)} />;
}

function ImpactPanel({ projectId, cr, onClose }: { projectId: string; cr: CrRef; onClose: () => void }) {
  const router = useRouter();
  const { gpu, modelId, setModelId, cached, model, ensureEngine, interrupt } = useWebLlm();
  const [request, setRequest] = useState(() => [cr.title, withImpact(cr.description, "")].filter(Boolean).join("\n\n"));
  const [rows, setRows] = useState<ImpactRow[] | null>(null);
  const [sizeDays, setSizeDays] = useState<SizeDays>(DEFAULT_SIZE_DAYS);
  const [setDays, setSetDays] = useState(true);
  const [addList, setAddList] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [saving, startSaving] = useActionTransition();
  const stopped = useRef(false);

  if (gpu === "checking") return null;

  async function run() {
    setNotice(null);
    setBusy(true);
    stopped.current = false;
    try {
      const tasks = await crImpactTasksAction(projectId);
      const engine = await ensureEngine();
      if (!engine) return;
      const candidates = pickCandidates(request, tasks);
      const messages = crImpactMessages(request, candidates);
      let best: ReturnType<typeof parseImpactAnswer> | null = null;
      // One retry: an answer that isn't JSON, or that marks most of the WBS shown as affected (keep the shorter).
      for (let attempt = 0; attempt < 2 && !stopped.current; attempt++) {
        try {
          const reply = await engine.chat.completions.create({
            messages,
            temperature: attempt === 0 ? 0.3 : 0.6,
            max_tokens: 1000,
            response_format: { type: "json_object", schema: JSON.stringify(CR_IMPACT_SCHEMA) },
          });
          const got = parseImpactAnswer(reply.choices[0]?.message?.content ?? "", request, candidates, tasks);
          if (looksLikeImpact(got.rows, candidates.length)) {
            best = got;
            break;
          }
          if (!best || got.rows.length < best.rows.length) best = got;
        } catch {
          // tried again below
        }
      }
      if (stopped.current && !best) return;
      const found = best?.rows ?? [];
      setRows([...found, ...alsoCheck(request, tasks, found)]);
      const notes = [
        tasks.length === 0 ? "This project has no WBS items yet, so everything listed is new work." : "",
        best?.dropped ? `${best.dropped} WBS number${best.dropped === 1 ? "" : "s"} the AI gave aren't in this WBS, so they were left out.` : "",
      ].filter(Boolean);
      setNotice(
        best
          ? { tone: "ok", text: ["AI draft: check every row, size and the total before you save.", ...notes].join(" ") }
          : { tone: "error", text: "The AI didn't return a usable list. Try again, or edit the request." }
      );
    } catch (e) {
      if (!stopped.current) setNotice({ tone: "error", text: errorText(e, "The AI check failed.") });
    } finally {
      setBusy(false);
    }
  }

  const update = (key: string, patch: Partial<ImpactRow>) => setRows((r) => (r ? r.map((x) => (x.key === key ? { ...x, ...patch } : x)) : r));
  const total = rows ? round(impactManDays(rows, sizeDays)) : 0;
  const ticked = rows?.filter((r) => r.include).length ?? 0;

  const save = () =>
    startSaving(async () => {
      if (!rows) return;
      try {
        await updateChangeRequest(cr.id, projectId, {
          ...(setDays ? { manDaysPlanned: total } : {}),
          ...(addList ? { description: withImpact(cr.description, impactText(rows)) } : {}),
        });
        setNotice({ tone: "ok", text: `Saved to ${cr.crCode}. Update the WBS itself on Delivery → Tasks, then set "WBS updated".` });
        setRows(null);
        router.refresh();
      } catch (e) {
        setNotice({ tone: "error", text: errorText(e, "Saving failed.") });
      }
    });

  return (
    <div className="mt-2 space-y-3 rounded-lg border border-teal-200 bg-teal-50/40 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-slate-600">
          Which WBS items this request touches, and what new work it needs, sized S/M/L. The AI runs on this computer and sees only WBS numbers and titles.
        </p>
        <button type="button" disabled={busy || saving} onClick={onClose} className="shrink-0 text-xs text-slate-500 hover:text-slate-700">
          Close
        </button>
      </div>
      {gpu === "none" ? (
        <p className="text-xs text-slate-500">This needs a recent Chrome or Edge with WebGPU.</p>
      ) : (
        <>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-600">The request (edit or paste the client&apos;s words)</span>
            <textarea
              className="h-28 w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={request}
              maxLength={MAX_REQUEST_CHARS}
              readOnly={busy}
              onChange={(e) => {
                setRequest(e.target.value);
                setRows(null);
              }}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {!busy ? (
              <button type="button" className={btn} disabled={!request.trim() || model.kind === "loading" || saving} onClick={() => void run()}>
                {rows ? "Check again" : "Check impact"}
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
              className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700"
              aria-label="AI model"
            >
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-500">{cached === null ? "" : cached ? "Downloaded in this browser." : "Not downloaded yet: the first check downloads it."}</span>
            {busy && model.kind !== "loading" && <span className="text-xs text-teal-800">Reading the request against the WBS…</span>}
          </div>
          <ModelProgress model={model} />
        </>
      )}
      {notice && !busy && <p className={clsx("text-xs", notice.tone === "ok" ? "text-teal-800" : notice.tone === "warn" ? "text-slate-600" : "text-risk-600")}>{notice.text}</p>}

      {rows && (
        <div className="space-y-2">
          {rows.length === 0 ? (
            <p className="text-sm text-slate-600">Nothing found. Add detail to the request and check again.</p>
          ) : (
            <div className="max-h-96 overflow-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-2 py-2" />
                    <th className="px-2 py-2 font-medium">WBS</th>
                    <th className="px-2 py-2 font-medium">Item and change</th>
                    <th className="px-2 py-2 font-medium">Size</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className={clsx("border-t border-slate-100 align-top", !r.include && "opacity-60")}>
                      <td className="px-2 py-1.5">
                        <input type="checkbox" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} aria-label="Include" />
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 font-mono text-xs text-slate-600">{r.wbsNumber ?? <span className="font-sans font-medium text-good-700">New</span>}</td>
                      <td className="px-2 py-1.5">
                        {r.wbsNumber ? (
                          <>
                            <p className="text-slate-800">{r.title}</p>
                            <input value={r.change} placeholder="What changes" maxLength={200} onChange={(e) => update(r.key, { change: e.target.value })} className={clsx(cell, "mt-1 w-full min-w-[14rem] text-xs")} />
                          </>
                        ) : (
                          <input value={r.title} maxLength={200} onChange={(e) => update(r.key, { title: e.target.value })} className={clsx(cell, "w-full min-w-[14rem]")} />
                        )}
                        {r.flags.map((f) => (
                          <p key={f} className="mt-0.5 text-xs text-warn-700">
                            {f}
                          </p>
                        ))}
                      </td>
                      <td className="px-2 py-1.5">
                        <select value={r.size} onChange={(e) => update(r.key, { size: e.target.value as Size })} className={cell} aria-label="Size">
                          {SIZES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span>Man-days per size:</span>
            {SIZES.map((s) => (
              <label key={s} className="flex items-center gap-1">
                {s}
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={sizeDays[s]}
                  onChange={(e) => setSizeDays((d) => ({ ...d, [s]: Math.max(0, Number(e.target.value) || 0) }))}
                  className={clsx(cell, "w-16")}
                />
              </label>
            ))}
            <span className="font-medium text-slate-800">
              {ticked} item{ticked === 1 ? "" : "s"} ticked · about {total} man-days
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-slate-700">
              <input type="checkbox" checked={setDays} onChange={(e) => setSetDays(e.target.checked)} />
              Set man-days planned to {total}
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-700">
              <input type="checkbox" checked={addList} onChange={(e) => setAddList(e.target.checked)} />
              Add the ticked list to the description
            </label>
            <button
              type="button"
              className="rounded-xl bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              disabled={saving || busy || ticked === 0 || (!setDays && !addList)}
              onClick={save}
            >
              {saving ? "Saving…" : `Save to ${cr.crCode}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
