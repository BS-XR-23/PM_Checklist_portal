"use client";

import { AI_MODELS, ModelProgress, useWebLlm } from "@/components/ai/use-web-llm";

/**
 * Whether this browser can run the AI assistant, which model it uses, and
 * whether that model is downloaded yet, with Download now (so the first
 * draft doesn't wait) and Remove. The choice of model is shared with every
 * AI tool (saved in this browser).
 */
export function AiModelStatus() {
  const { gpu, modelId, setModelId, cached, model, ensureEngine, removeModel } = useWebLlm();
  const busy = model.kind === "loading";

  if (gpu === "checking") return <section className="h-[92px] rounded-xl border border-slate-200 bg-white" aria-busy="true" />;
  if (gpu === "none")
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4">
        <h3 className="text-sm font-semibold text-amber-900">This browser can&apos;t run the AI assistant</h3>
        <p className="mt-0.5 text-xs text-amber-800">It needs WebGPU: use a recent Chrome or Edge on a laptop or desktop. The tools below won&apos;t show until then.</p>
      </section>
    );

  return (
    <section className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-slate-900">Model in this browser</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          {cached === null
            ? "Checking…"
            : cached || model.kind === "ready"
              ? "Downloaded: drafts start straight away."
              : "Not downloaded yet: the first draft downloads it once, or download it now."}
        </p>
        <ModelProgress model={model} />
      </div>
      <select
        value={modelId}
        disabled={busy}
        onChange={(e) => setModelId(e.target.value)}
        className="rounded-md border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
        aria-label="AI model"
      >
        {AI_MODELS.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>
      {cached || model.kind === "ready" ? (
        <button type="button" onClick={() => void removeModel()} disabled={busy} className="text-xs text-slate-500 underline hover:text-slate-800">
          Remove model
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void ensureEngine()}
          disabled={busy || cached === null}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {busy ? "Downloading…" : "Download now"}
        </button>
      )}
    </section>
  );
}
