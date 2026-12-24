"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import type { WebWorkerMLCEngine } from "@mlc-ai/web-llm";
import { AI_MODELS, ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";
import {
  MAX_REQUIREMENT_CHARS,
  UAT_PRIORITIES,
  UAT_SCHEMA,
  buildUatDraft,
  formatSteps,
  parseStepsText,
  parseUatAnswer,
  uatMessages,
  uatScenarioFor,
  uatTaskLabel,
  type DraftCase,
  type ExtractedCase,
  type UatPriority,
} from "@/lib/uat-cases-ai";
import { saveDraftUatCases } from "./actions";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

type Task = { id: string; wbsNumber: string; title: string; milestoneId: string | null; milestoneName: string | null; sprintName: string | null };
type Result = { cases: ExtractedCase[]; requirement: string };
type Failure = { taskId: string; label: string; message: string };
type Row = DraftCase & { stepsText: string };

/** Each task is one model call of ~20-40 s on a laptop, so a run is capped. */
const MAX_TASKS_PER_RUN = 25;

const btn =
  "inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50";
const card = "rounded-lg border border-slate-200 bg-white p-4";
const field = "w-full rounded border border-slate-200 px-1.5 py-1 text-xs text-slate-700";

const fmtSecs = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};

export function UatDraftClient({
  projectId,
  tasks,
  existingTitles,
  coveredScenarios,
  releases,
}: {
  projectId: string;
  tasks: Task[];
  existingTitles: string[];
  coveredScenarios: string[];
  releases: { id: string; label: string }[];
}) {
  const { gpu, modelId, setModelId, cached, model, ensureEngine, removeModel, interrupt } = useWebLlm();
  const covered = useMemo(() => new Set(coveredScenarios), [coveredScenarios]);
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [requirements, setRequirements] = useState<Record<string, string>>({});

  const [running, setRunning] = useState(false);
  const stopRef = useRef(false);
  const [progress, setProgress] = useState<{ done: number; total: number; current: string; elapsed: number } | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [failures, setFailures] = useState<Failure[]>([]);

  const [rows, setRows] = useState<Row[]>([]);
  const [edited, setEdited] = useState(false);
  const [releaseId, setReleaseId] = useState(releases[0]?.id ?? "");
  const [saving, startSaving] = useActionTransition();
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const pickedTasks = picked.map((id) => taskById.get(id)).filter((t): t is Task => !!t);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((t) => `${t.wbsNumber} ${t.title} ${t.milestoneName ?? ""} ${t.sprintName ?? ""}`.toLowerCase().includes(q));
  }, [tasks, filter]);
  const withRequirement = pickedTasks.filter((t) => (requirements[t.id] ?? "").trim()).length;
  const includedCount = rows.filter((r) => r.include).length;

  function togglePick(id: string, on: boolean) {
    setPicked((prev) => (on ? (prev.includes(id) || prev.length >= MAX_TASKS_PER_RUN ? prev : [...prev, id]) : prev.filter((x) => x !== id)));
  }

  async function draftTask(engine: WebWorkerMLCEngine, task: Task, requirement: string): Promise<ExtractedCase[]> {
    let lastError: unknown = null;
    // One retry: a small model sometimes cuts its JSON short.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const reply = await engine.chat.completions.create({
          messages: uatMessages({ title: task.title, requirement }),
          temperature: attempt === 0 ? 0.2 : 0.5,
          max_tokens: 1000,
          response_format: { type: "json_object", schema: JSON.stringify(UAT_SCHEMA) },
        });
        return parseUatAnswer(reply.choices[0]?.message?.content ?? "");
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("No usable answer.");
  }

  async function run(only?: string[]) {
    if (edited && !(await confirmAction("Running again rebuilds the draft and drops your edits to it. Continue?"))) return;
    const engine = await ensureEngine();
    if (!engine) return;
    const todo = pickedTasks.filter((t) => !only || only.includes(t.id));
    const nextResults = { ...results };
    const nextFailures = failures.filter((f) => !todo.some((t) => t.id === f.taskId));
    stopRef.current = false;
    setRunning(true);
    const startedAt = Date.now();
    for (let i = 0; i < todo.length; i++) {
      if (stopRef.current) break;
      const t = todo[i];
      const requirement = (requirements[t.id] ?? "").trim();
      setProgress({ done: i, total: todo.length, current: uatTaskLabel(t), elapsed: Date.now() - startedAt });
      try {
        nextResults[t.id] = { cases: await draftTask(engine, t, requirement), requirement };
      } catch (e) {
        delete nextResults[t.id];
        nextFailures.push({ taskId: t.id, label: uatTaskLabel(t), message: errorText(e, "Failed") });
      }
      setResults({ ...nextResults });
      setFailures([...nextFailures]);
    }
    const doneCount = todo.filter((t) => t.id in nextResults || nextFailures.some((f) => f.taskId === t.id)).length;
    setProgress({ done: doneCount, total: todo.length, current: "", elapsed: Date.now() - startedAt });
    setRunning(false);
    // Rebuild in pick order from every answer so far.
    const draft = buildUatDraft(
      pickedTasks.filter((t) => t.id in nextResults).map((t) => ({ task: { ...t, requirement: nextResults[t.id].requirement }, cases: nextResults[t.id].cases })),
      existingTitles
    );
    setRows(draft.map((c) => ({ ...c, stepsText: formatSteps(c.steps) })));
    setEdited(false);
    setSaveNotice(null);
  }

  function stop() {
    stopRef.current = true;
    interrupt();
  }

  function updateRow(key: string, patch: Partial<Row>) {
    setEdited(true);
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function save() {
    const payload = rows
      .filter((r) => r.include && r.title.trim())
      .map((r) => {
        const task = taskById.get(r.taskId);
        return {
          title: r.title.trim(),
          scenario: task ? uatScenarioFor(task) : "",
          preconditions: r.preconditions.trim(),
          steps: formatSteps(parseStepsText(r.stepsText)),
          expectedResult: r.expectedResult.trim(),
          priority: r.priority,
          milestoneId: r.milestoneId,
        };
      });
    if (payload.length === 0) return;
    const release = releases.find((r) => r.id === releaseId)?.label;
    if (!(await confirmAction(`Save ${payload.length} test case${payload.length === 1 ? "" : "s"} to the UAT register${release ? ` under ${release}` : " with no release"}?`))) return;
    setSaveError(null);
    startSaving(async () => {
      try {
        const r = await saveDraftUatCases(projectId, { releaseId: releaseId || null, cases: payload });
        setSaveNotice(`Saved ${r.created} case${r.created === 1 ? "" : "s"}` + (r.skipped ? `; ${r.skipped} were already in the register.` : "."));
        setEdited(false);
      } catch (e) {
        setSaveError(errorText(e, "Saving failed."));
      }
    });
  }

  if (gpu === "checking") return <p className="text-sm text-slate-500">Checking this browser…</p>;
  if (gpu === "none")
    return (
      <div className={`${card} text-sm text-slate-600`}>
        This browser can&apos;t run the AI model: it needs WebGPU. Use a recent Chrome or Edge on a laptop with a graphics chip (most laptops
        from the last few years, including Apple Silicon Macs).
      </div>
    );
  if (tasks.length === 0)
    return (
      <div className={`${card} text-sm text-slate-600`}>
        This project has no WBS tasks yet. Add them on the{" "}
        <Link href={`/projects/${projectId}/delivery/tasks`} className="underline">
          Tasks
        </Link>{" "}
        tab first.
      </div>
    );

  const avgMs = progress && progress.done > 0 ? progress.elapsed / progress.done : null;

  return (
    <div className="space-y-6">
      {/* 1. Tasks */}
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">1. Pick the WBS tasks to test</h3>
          <span className="text-xs text-slate-500">
            {picked.length} of at most {MAX_TASKS_PER_RUN} picked
            {picked.length > 0 && (
              <button type="button" className="ml-2 underline" disabled={running} onClick={() => setPicked([])}>
                clear
              </button>
            )}
          </span>
        </div>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by WBS#, title, milestone or sprint"
          className="mt-3 w-full max-w-sm rounded-md border border-slate-200 px-2 py-1.5 text-xs"
        />
        <div className="mt-2 max-h-72 overflow-auto rounded border border-slate-100">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="w-8 p-1.5" />
                <th className="p-1.5">WBS#</th>
                <th className="p-1.5">Task</th>
                <th className="p-1.5">Milestone</th>
                <th className="p-1.5">Sprint</th>
                <th className="p-1.5">UAT</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => {
                const on = picked.includes(t.id);
                const result = results[t.id];
                const failed = failures.find((f) => f.taskId === t.id);
                return (
                  <tr key={t.id} className="border-t border-slate-100">
                    <td className="p-1.5">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={running || (!on && picked.length >= MAX_TASKS_PER_RUN)}
                        onChange={(e) => togglePick(t.id, e.target.checked)}
                      />
                    </td>
                    <td className="p-1.5 tabular-nums text-slate-500">{t.wbsNumber}</td>
                    <td className="p-1.5 text-slate-700">{t.title}</td>
                    <td className="p-1.5 text-slate-500">{t.milestoneName ?? ""}</td>
                    <td className="p-1.5 text-slate-500">{t.sprintName ?? ""}</td>
                    <td className="p-1.5">
                      {failed ? (
                        <span className="text-risk-600" title={failed.message}>
                          failed
                        </span>
                      ) : result ? (
                        <span className="text-slate-700">{result.cases.length} drafted</span>
                      ) : covered.has(uatScenarioFor(t)) ? (
                        <span className="text-good-700">has cases</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 2. Requirements */}
      {pickedTasks.length > 0 && (
        <section className={card}>
          <h3 className="text-sm font-semibold text-slate-900">2. Paste each task&apos;s requirement (recommended)</h3>
          <p className="mt-1 text-xs text-slate-500">
            The matching part of the SRS or user story. Without it the model only has the task title, and its steps are guesses.{" "}
            {withRequirement} of {pickedTasks.length} have one.
          </p>
          <div className="mt-3 space-y-3">
            {pickedTasks.map((t) => {
              const text = requirements[t.id] ?? "";
              return (
                <div key={t.id}>
                  <label className="text-xs font-medium text-slate-700">{uatTaskLabel(t)}</label>
                  <textarea
                    value={text}
                    disabled={running}
                    maxLength={MAX_REQUIREMENT_CHARS}
                    onChange={(e) => setRequirements((p) => ({ ...p, [t.id]: e.target.value }))}
                    rows={2}
                    placeholder="e.g. Patients can book a free slot up to 30 days ahead. A booking can be cancelled up to 2 hours before."
                    className="mt-1 w-full rounded-md border border-slate-200 p-2 text-xs text-slate-700"
                  />
                  {text.length > MAX_REQUIREMENT_CHARS * 0.9 && (
                    <p className="text-[11px] text-warn-700">
                      {text.length.toLocaleString()} of {MAX_REQUIREMENT_CHARS.toLocaleString()} characters: the model can&apos;t read more.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. The model */}
      {pickedTasks.length > 0 && (
        <section className={card}>
          <h3 className="text-sm font-semibold text-slate-900">3. Draft the cases</h3>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <select
              value={modelId}
              disabled={running || model.kind === "loading"}
              onChange={(e) => setModelId(e.target.value)}
              className="rounded-md border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
            >
              {AI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-500">
              {cached === null ? "" : cached ? "Downloaded in this browser." : "Not downloaded yet: the first run downloads it."}
            </span>
            {cached && (
              <button type="button" className={btn} disabled={running || model.kind === "loading"} onClick={() => void removeModel()}>
                Remove model
              </button>
            )}
          </div>

          <ModelProgress model={model} />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!running ? (
              <button type="button" className={btnPrimary} disabled={model.kind === "loading"} onClick={() => void run()}>
                Draft cases for {pickedTasks.length} task{pickedTasks.length === 1 ? "" : "s"}
              </button>
            ) : (
              <button type="button" className={btn} onClick={stop}>
                Stop
              </button>
            )}
            {!running && failures.length > 0 && (
              <button type="button" className={btn} onClick={() => void run(failures.map((f) => f.taskId))}>
                Retry {failures.length} failed task{failures.length === 1 ? "" : "s"}
              </button>
            )}
          </div>

          {progress && (
            <p className="mt-2 text-xs text-slate-600">
              {running ? (
                <>
                  Task {progress.done + 1} of {progress.total}: <strong>{progress.current}</strong>
                  {avgMs && <> · about {fmtSecs(avgMs * (progress.total - progress.done))} left</>}
                </>
              ) : (
                <>
                  Drafted {progress.done} of {progress.total} tasks in {fmtSecs(progress.elapsed)}
                  {failures.length > 0 && <>; {failures.length} failed</>}.
                </>
              )}
            </p>
          )}
        </section>
      )}

      {/* 4. Review */}
      {rows.length > 0 && (
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">4. Review the cases</h3>
              <p className="mt-1 text-xs text-slate-600">
                {rows.length} drafted, {includedCount} ticked to save. Edit anything; one step per line.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              Release
              <select value={releaseId} onChange={(e) => setReleaseId(e.target.value)} className="rounded-md border border-slate-200 px-2 py-1.5 text-xs text-slate-700">
                <option value="">No release</option>
                {releases.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-3 space-y-4">
            {rows.map((r, i) => (
              <div key={r.key}>
                {(i === 0 || rows[i - 1].taskId !== r.taskId) && <p className="mb-1 text-xs font-semibold text-slate-500">{r.taskLabel}</p>}
                <div className={`rounded-md border border-slate-100 p-2 ${r.include ? "" : "opacity-50"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="checkbox" checked={r.include} onChange={(e) => updateRow(r.key, { include: e.target.checked })} aria-label="Save this case" />
                    <input value={r.title} onChange={(e) => updateRow(r.key, { title: e.target.value })} className={`${field} min-w-60 flex-1 font-medium`} aria-label="Title" />
                    <select
                      value={r.priority}
                      onChange={(e) => updateRow(r.key, { priority: e.target.value as UatPriority })}
                      className="rounded border border-slate-200 px-1 py-1 text-xs"
                      aria-label="Priority"
                    >
                      {UAT_PRIORITIES.map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                  {(r.duplicate || r.flags.length > 0) && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {r.duplicate && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">Already in the register: unticked</span>}
                      {r.flags.map((f) => (
                        <span key={f} className="rounded bg-warn-50 px-1.5 py-0.5 text-[11px] text-warn-800">
                          {f}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 grid gap-2 md:grid-cols-3">
                    <label className="text-[11px] text-slate-500">
                      Preconditions
                      <textarea value={r.preconditions} onChange={(e) => updateRow(r.key, { preconditions: e.target.value })} rows={4} className={field} />
                    </label>
                    <label className="text-[11px] text-slate-500">
                      Steps
                      <textarea value={r.stepsText} onChange={(e) => updateRow(r.key, { stepsText: e.target.value })} rows={4} className={field} />
                    </label>
                    <label className="text-[11px] text-slate-500">
                      Expected result
                      <textarea value={r.expectedResult} onChange={(e) => updateRow(r.key, { expectedResult: e.target.value })} rows={4} className={field} />
                    </label>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className={btnPrimary} disabled={saving || includedCount === 0 || running} onClick={save}>
              {saving ? "Saving…" : `Save ${includedCount} case${includedCount === 1 ? "" : "s"} to UAT`}
            </button>
            {saveNotice && (
              <span className="text-xs text-good-700">
                {saveNotice}{" "}
                <Link href={`/projects/${projectId}/delivery/uat`} className="underline">
                  Open UAT
                </Link>
              </span>
            )}
            {saveError && <span className="text-xs text-risk-600">{saveError}</span>}
          </div>
        </section>
      )}
    </div>
  );
}
