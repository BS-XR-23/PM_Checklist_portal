"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { WebWorkerMLCEngine } from "@mlc-ai/web-llm";
import {
  DEFAULT_SIZE_DAYS,
  EXTRACTION_SCHEMA,
  SIZES,
  applySizeDays,
  buildDraft,
  draftTaskTitle,
  draftTotals,
  extractionMessages,
  numberDraft,
  parseDocx,
  parseExtraction,
  parseText,
  splitSections,
  type DraftRow,
  type ExtractedFeature,
  type Size,
  type SizeDays,
  type SrsSection,
} from "@/lib/srs-wbs";
import { saveDraftWbs } from "./actions";

// Models from WebLLM's prebuilt list. Both have a 4k context, which is why
// lib/srs-wbs.ts sends at most ~6,000 characters of SRS per call.
const MODELS = [
  { id: "Qwen2.5-3B-Instruct-q4f16_1-MLC", label: "Standard (Qwen 2.5 3B, about 2 GB)" },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", label: "Light, for weaker laptops (Qwen 2.5 1.5B, about 1 GB)" },
] as const;

type GpuState = "checking" | "ok" | "none";
type ModelState =
  | { kind: "idle" }
  | { kind: "loading"; progress: number; text: string }
  | { kind: "ready" }
  | { kind: "error"; message: string };
type Failure = { sectionId: string; title: string; message: string };

const btn =
  "inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50";
const card = "rounded-lg border border-slate-200 bg-white p-4";

const fmtSecs = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};

export function SrsToWbsClient({ projectId, existingTasks }: { projectId: string; existingTasks: number }) {
  const [gpu, setGpu] = useState<GpuState>("checking");
  const [sourceName, setSourceName] = useState("");
  const [pasted, setPasted] = useState("");
  const [readError, setReadError] = useState<string | null>(null);
  const [sections, setSections] = useState<SrsSection[]>([]);

  const [modelId, setModelId] = useState<string>(MODELS[0].id);
  const [cached, setCached] = useState<boolean | null>(null);
  const [model, setModel] = useState<ModelState>({ kind: "idle" });
  const engineRef = useRef<WebWorkerMLCEngine | null>(null);
  const loadedIdRef = useRef<string | null>(null);

  const [running, setRunning] = useState(false);
  const stopRef = useRef(false);
  const [progress, setProgress] = useState<{ done: number; total: number; current: string; startedAt: number; elapsed: number } | null>(null);
  const [results, setResults] = useState<Record<string, ExtractedFeature[]>>({});
  const [failures, setFailures] = useState<Failure[]>([]);

  const [sizeDays, setSizeDays] = useState<SizeDays>(DEFAULT_SIZE_DAYS);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [edited, setEdited] = useState(false);
  const [saving, startSaving] = useTransition();
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // WebGPU check: without it the model can't run, so nothing else is offered.
  useEffect(() => {
    const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } };
    if (!nav.gpu) {
      setGpu("none");
      return;
    }
    nav.gpu
      .requestAdapter()
      .then((a) => setGpu(a ? "ok" : "none"))
      .catch(() => setGpu("none"));
  }, []);

  // Is the chosen model already in this browser? Decides the download warning.
  useEffect(() => {
    if (gpu !== "ok") return;
    let live = true;
    setCached(null);
    import("@mlc-ai/web-llm")
      .then((w) => w.hasModelInCache(modelId))
      .then((has) => live && setCached(has))
      .catch(() => live && setCached(false));
    return () => {
      live = false;
    };
  }, [gpu, modelId, model.kind]);

  // Free the GPU memory when the PM leaves the page.
  useEffect(() => () => void engineRef.current?.unload(), []);

  const included = sections.filter((s) => s.include);
  const totals = useMemo(() => draftTotals(rows), [rows]);

  async function readFile(file: File) {
    setReadError(null);
    try {
      const name = file.name.toLowerCase();
      if (name.endsWith(".pdf")) throw new Error("PDF isn't supported yet. Save the SRS as .docx, or paste its text below.");
      const blocks = name.endsWith(".docx") ? parseDocx(await file.arrayBuffer()) : parseText(await file.text());
      loadSections(splitSections(blocks), file.name);
    } catch (e) {
      setReadError(e instanceof Error ? e.message : "Couldn't read that file.");
    }
  }

  function loadSections(next: SrsSection[], name: string) {
    if (next.length === 0) {
      setReadError("No text found in it.");
      return;
    }
    setSections(next);
    setSourceName(name);
    setResults({});
    setFailures([]);
    setRows([]);
    setEdited(false);
    setProgress(null);
    setSaveNotice(null);
  }

  async function loadModel(): Promise<WebWorkerMLCEngine | null> {
    if (engineRef.current && loadedIdRef.current === modelId) return engineRef.current;
    if (!cached) {
      const size = modelId.includes("1.5B") ? "about 1 GB" : "about 2 GB";
      if (!window.confirm(`This downloads the AI model (${size}) into this browser, once. Later runs use the saved copy. Continue?`)) return null;
    }
    setModel({ kind: "loading", progress: 0, text: "Starting…" });
    try {
      await engineRef.current?.unload();
      const webllm = await import("@mlc-ai/web-llm");
      const worker = new Worker(new URL("./srs-wbs.worker.ts", import.meta.url), { type: "module" });
      const engine = await webllm.CreateWebWorkerMLCEngine(worker, modelId, {
        initProgressCallback: (r) => setModel({ kind: "loading", progress: r.progress, text: r.text }),
      });
      engineRef.current = engine;
      loadedIdRef.current = modelId;
      setModel({ kind: "ready" });
      setCached(true);
      return engine;
    } catch (e) {
      setModel({ kind: "error", message: e instanceof Error ? e.message : "The model didn't load." });
      return null;
    }
  }

  async function removeModel() {
    if (!window.confirm("Remove the downloaded model from this browser? The next run downloads it again.")) return;
    await engineRef.current?.unload();
    engineRef.current = null;
    loadedIdRef.current = null;
    const webllm = await import("@mlc-ai/web-llm");
    await webllm.deleteModelAllInfoInCache(modelId);
    setModel({ kind: "idle" });
    setCached(false);
  }

  async function extract(engine: WebWorkerMLCEngine, section: SrsSection): Promise<ExtractedFeature[]> {
    let lastError: unknown = null;
    // One retry: a small model sometimes cuts its JSON short.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const reply = await engine.chat.completions.create({
          messages: extractionMessages(section),
          temperature: attempt === 0 ? 0.2 : 0.5,
          max_tokens: 1024,
          response_format: { type: "json_object", schema: JSON.stringify(EXTRACTION_SCHEMA) },
        });
        return parseExtraction(reply.choices[0]?.message?.content ?? "");
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("No usable answer.");
  }

  async function run(only?: string[]) {
    if (edited && !window.confirm("Running again rebuilds the draft and drops your edits to it. Continue?")) return;
    const engine = await loadModel();
    if (!engine) return;
    const todo = included.filter((s) => !only || only.includes(s.id));
    const nextResults = { ...results };
    const nextFailures = failures.filter((f) => !todo.some((s) => s.id === f.sectionId));
    stopRef.current = false;
    setRunning(true);
    const startedAt = Date.now();
    for (let i = 0; i < todo.length; i++) {
      if (stopRef.current) break;
      const s = todo[i];
      setProgress({ done: i, total: todo.length, current: s.title, startedAt, elapsed: Date.now() - startedAt });
      try {
        nextResults[s.id] = await extract(engine, s);
      } catch (e) {
        delete nextResults[s.id];
        nextFailures.push({ sectionId: s.id, title: s.title, message: e instanceof Error ? e.message : "Failed" });
      }
      setResults({ ...nextResults });
      setFailures([...nextFailures]);
    }
    const doneCount = todo.filter((s) => s.id in nextResults || nextFailures.some((f) => f.sectionId === s.id)).length;
    setProgress({ done: doneCount, total: todo.length, current: "", startedAt, elapsed: Date.now() - startedAt });
    setRunning(false);
    // Rebuild in SRS order from every answer so far.
    setRows(buildDraft(sections.filter((s) => s.include && s.id in nextResults).map((s) => ({ section: s, features: nextResults[s.id] })), sizeDays));
    setEdited(false);
    setSaveNotice(null);
  }

  function stop() {
    stopRef.current = true;
    void engineRef.current?.interruptGenerate();
  }

  function updateRow(key: string, patch: Partial<DraftRow>) {
    setEdited(true);
    setRows((prev) => {
      const next = prev.map((r) => {
        if (r.key !== key) return r;
        const merged = { ...r, ...patch };
        // A new size moves the mandays too, unless the PM typed them.
        if (patch.size && !r.daysEdited) merged.mandays = sizeDays[patch.size];
        return merged;
      });
      return "include" in patch || "feature" in patch || "module" in patch ? numberDraft(next) : next;
    });
  }

  function changeSizeDays(size: Size, value: number) {
    const next = { ...sizeDays, [size]: value };
    setSizeDays(next);
    setRows((prev) => applySizeDays(prev, next));
  }

  async function downloadXlsx() {
    const XLSX = await import("xlsx");
    // WBS#, Title and Story Points are the columns the Tasks tab's upload reads.
    const sheet = XLSX.utils.json_to_sheet(
      rows
        .filter((r) => r.include)
        .map((r) => ({
          "WBS#": r.wbsNumber,
          Title: draftTaskTitle(r),
          "Story Points": r.mandays,
          Module: r.module,
          Feature: r.feature,
          "Work item": r.item,
          Size: r.size,
          "SRS section": r.sectionTitle,
        }))
    );
    sheet["!cols"] = [{ wch: 8 }, { wch: 60 }, { wch: 12 }, { wch: 28 }, { wch: 28 }, { wch: 40 }, { wch: 6 }, { wch: 30 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, "Draft WBS");
    XLSX.writeFile(wb, `${sourceName.replace(/\.[^.]+$/, "") || "SRS"} - draft WBS.xlsx`);
  }

  function save() {
    const payload = rows.filter((r) => r.include).map((r) => ({ wbsNumber: r.wbsNumber, title: draftTaskTitle(r), storyPoints: r.mandays }));
    if (payload.length === 0) return;
    const warn = existingTasks > 0 ? `\n\nThe WBS already has ${existingTasks} task${existingTasks === 1 ? "" : "s"}; these are added alongside them.` : "";
    if (!window.confirm(`Save ${payload.length} rows (${totals.mandays} mandays as story points) to this project's WBS?${warn}`)) return;
    setSaveError(null);
    startSaving(async () => {
      try {
        const r = await saveDraftWbs(projectId, payload, sourceName);
        setSaveNotice(`Saved ${r.created} task${r.created === 1 ? "" : "s"} to the WBS` + (r.skipped ? `; ${r.skipped} were already there.` : "."));
      } catch (e) {
        setSaveError(e instanceof Error ? e.message : "Saving failed.");
      }
    });
  }

  if (gpu === "checking") return <p className="text-sm text-slate-500">Checking this browser…</p>;
  if (gpu === "none")
    return (
      <div className={`${card} text-sm text-slate-600`}>
        This browser can&apos;t run the AI model: it needs WebGPU. Use a recent Chrome or Edge on a laptop with a graphics chip
        (most laptops from the last few years, including Apple Silicon Macs).
      </div>
    );

  const avgMs = progress && progress.done > 0 ? progress.elapsed / progress.done : null;

  return (
    <div className="space-y-6">
      {/* 1. The SRS */}
      <section className={card}>
        <h3 className="text-sm font-semibold text-slate-900">1. The SRS</h3>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".docx,.txt,.md"
            disabled={running}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void readFile(f);
              e.target.value = "";
            }}
            className="text-xs text-slate-500 file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs file:font-medium file:text-slate-600 hover:file:bg-slate-200"
          />
          <span className="text-xs text-slate-400">.docx, .txt or .md — or paste the text:</span>
        </div>
        <textarea
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          disabled={running}
          rows={3}
          placeholder={"# 3. Functional requirements\n## 3.1 User management\nAdmins can invite users by email…"}
          className="mt-2 w-full rounded-md border border-slate-200 p-2 font-mono text-xs text-slate-700"
        />
        <button type="button" className={btn} disabled={running || !pasted.trim()} onClick={() => loadSections(splitSections(parseText(pasted)), "Pasted SRS")}>
          Use pasted text
        </button>
        {readError && <p className="mt-2 text-xs text-red-600">{readError}</p>}

        {sections.length > 0 && (
          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                <strong>{sourceName}</strong>: {sections.length} sections, {included.length} ticked to send. Unticked: background
                sections like introduction and glossary.
              </p>
              <div className="flex gap-2">
                <button type="button" className={btn} disabled={running} onClick={() => setSections((p) => p.map((s) => ({ ...s, include: true })))}>
                  Tick all
                </button>
                <button type="button" className={btn} disabled={running} onClick={() => setSections((p) => p.map((s) => ({ ...s, include: false })))}>
                  Untick all
                </button>
              </div>
            </div>
            <div className="mt-2 max-h-72 overflow-auto rounded border border-slate-100">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="w-8 p-1.5" />
                    <th className="p-1.5">Section</th>
                    <th className="p-1.5">Module</th>
                    <th className="p-1.5 text-right">Characters</th>
                    <th className="p-1.5 text-right">Found</th>
                  </tr>
                </thead>
                <tbody>
                  {sections.map((s) => {
                    const found = results[s.id];
                    const failed = failures.find((f) => f.sectionId === s.id);
                    return (
                      <tr key={s.id} className="border-t border-slate-100" title={s.text.slice(0, 400)}>
                        <td className="p-1.5">
                          <input
                            type="checkbox"
                            checked={s.include}
                            disabled={running}
                            onChange={(e) => setSections((p) => p.map((x) => (x.id === s.id ? { ...x, include: e.target.checked } : x)))}
                          />
                        </td>
                        <td className="p-1.5 text-slate-700">{s.path.slice(0, -1).concat(s.title).join(" › ")}</td>
                        <td className="p-1.5 text-slate-500">{s.module}</td>
                        <td className="p-1.5 text-right tabular-nums text-slate-500">{s.text.length.toLocaleString()}</td>
                        <td className="p-1.5 text-right tabular-nums">
                          {failed ? (
                            <span className="text-red-600" title={failed.message}>
                              failed
                            </span>
                          ) : found ? (
                            <span className="text-slate-700">{found.reduce((n, f) => n + f.items.length, 0)} items</span>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* 2. The model */}
      {sections.length > 0 && (
        <section className={card}>
          <h3 className="text-sm font-semibold text-slate-900">2. Draft it</h3>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <select
              value={modelId}
              disabled={running || model.kind === "loading"}
              onChange={(e) => setModelId(e.target.value)}
              className="rounded-md border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
            >
              {MODELS.map((m) => (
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

          {model.kind === "loading" && (
            <div className="mt-3">
              <div className="h-2 w-full overflow-hidden rounded bg-slate-100">
                <div className="h-2 bg-blue-500 transition-all" style={{ width: `${Math.round(model.progress * 100)}%` }} />
              </div>
              <p className="mt-1 text-xs text-slate-500">{model.text}</p>
            </div>
          )}
          {model.kind === "error" && <p className="mt-2 text-xs text-red-600">The model didn&apos;t load: {model.message}</p>}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!running ? (
              <button type="button" className={btnPrimary} disabled={included.length === 0 || model.kind === "loading"} onClick={() => void run()}>
                Draft WBS from {included.length} section{included.length === 1 ? "" : "s"}
              </button>
            ) : (
              <button type="button" className={btn} onClick={stop}>
                Stop
              </button>
            )}
            {!running && failures.length > 0 && (
              <button type="button" className={btn} onClick={() => void run(failures.map((f) => f.sectionId))}>
                Retry {failures.length} failed section{failures.length === 1 ? "" : "s"}
              </button>
            )}
          </div>

          {progress && (
            <p className="mt-2 text-xs text-slate-600">
              {running ? (
                <>
                  Section {progress.done + 1} of {progress.total}: <strong>{progress.current}</strong>
                  {avgMs && <> · about {fmtSecs(avgMs * (progress.total - progress.done))} left</>}
                </>
              ) : (
                <>
                  Read {progress.done} of {progress.total} sections in {fmtSecs(progress.elapsed)}
                  {progress.done > 0 && <> ({fmtSecs(progress.elapsed / progress.done)} per section)</>}
                  {failures.length > 0 && <>; {failures.length} failed</>}.
                </>
              )}
            </p>
          )}
        </section>
      )}

      {/* 3. Review */}
      {rows.length > 0 && (
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">3. Review the draft</h3>
              <p className="mt-1 text-xs text-slate-600">
                {totals.modules} modules · {totals.features} features · {totals.items} work items · <strong>{totals.mandays} mandays</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>Mandays per size:</span>
              {SIZES.map((s) => (
                <label key={s} className="flex items-center gap-1">
                  {s}
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={sizeDays[s]}
                    onChange={(e) => changeSizeDays(s, Math.max(0, Number(e.target.value) || 0))}
                    className="w-14 rounded border border-slate-200 px-1 py-0.5 text-right"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="mt-3 max-h-[32rem] overflow-auto rounded border border-slate-100">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="w-8 p-1.5" />
                  <th className="p-1.5">WBS#</th>
                  <th className="p-1.5">Module</th>
                  <th className="p-1.5">Feature</th>
                  <th className="p-1.5">Work item</th>
                  <th className="p-1.5">Size</th>
                  <th className="p-1.5 text-right">Mandays</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className={`border-t border-slate-100 ${r.include ? "" : "opacity-40"}`} title={`From: ${r.sectionTitle}`}>
                    <td className="p-1.5">
                      <input type="checkbox" checked={r.include} onChange={(e) => updateRow(r.key, { include: e.target.checked })} />
                    </td>
                    <td className="p-1.5 tabular-nums text-slate-500">{r.wbsNumber}</td>
                    <td className="p-1.5">
                      <input value={r.module} onChange={(e) => updateRow(r.key, { module: e.target.value })} className="w-full min-w-28 rounded border border-transparent px-1 py-0.5 hover:border-slate-200 focus:border-slate-300" />
                    </td>
                    <td className="p-1.5">
                      <input value={r.feature} onChange={(e) => updateRow(r.key, { feature: e.target.value })} className="w-full min-w-28 rounded border border-transparent px-1 py-0.5 hover:border-slate-200 focus:border-slate-300" />
                    </td>
                    <td className="p-1.5">
                      <input value={r.item} onChange={(e) => updateRow(r.key, { item: e.target.value })} className="w-full min-w-48 rounded border border-transparent px-1 py-0.5 hover:border-slate-200 focus:border-slate-300" />
                    </td>
                    <td className="p-1.5">
                      <select value={r.size} onChange={(e) => updateRow(r.key, { size: e.target.value as Size })} className="rounded border border-slate-200 px-1 py-0.5">
                        {SIZES.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-1.5 text-right">
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={r.mandays}
                        onChange={(e) => updateRow(r.key, { mandays: Math.max(0, Number(e.target.value) || 0), daysEdited: true })}
                        className="w-16 rounded border border-slate-200 px-1 py-0.5 text-right"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className={btnPrimary} disabled={saving || totals.items === 0 || running} onClick={save}>
              {saving ? "Saving…" : `Save ${totals.items} rows to the WBS`}
            </button>
            <button type="button" className={btn} disabled={totals.items === 0} onClick={() => void downloadXlsx()}>
              Download .xlsx
            </button>
            {saveNotice && (
              <span className="text-xs text-emerald-700">
                {saveNotice}{" "}
                <Link href={`/projects/${projectId}/delivery/tasks`} className="underline">
                  Open Tasks
                </Link>
              </span>
            )}
            {saveError && <span className="text-xs text-red-600">{saveError}</span>}
          </div>
        </section>
      )}
    </div>
  );
}
