"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WebWorkerMLCEngine } from "@mlc-ai/web-llm";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

// The experimental AI assistant's model (plan section 8), shared by every
// page that drafts with it, so a PM downloads it once per browser. It runs
// on the PM's own GPU (WebGPU), in a worker; nothing is sent to a server.
// The WebLLM library is imported only when a PM starts a draft.

// From WebLLM's prebuilt list. Both have a 4k-token context.
export const AI_MODELS = [
  { id: "Qwen2.5-3B-Instruct-q4f16_1-MLC", label: "Standard (Qwen 2.5 3B, about 2 GB)", size: "about 2 GB" },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", label: "Light, for weaker laptops (Qwen 2.5 1.5B, about 1 GB)", size: "about 1 GB" },
] as const;

const MODEL_KEY = "ai:model";

export type GpuState = "checking" | "ok" | "none";
export type ModelState =
  | { kind: "idle" }
  | { kind: "loading"; progress: number; text: string }
  | { kind: "ready" }
  | { kind: "error"; message: string };

export function useWebLlm() {
  const [gpu, setGpu] = useState<GpuState>("checking");
  const [modelId, setModelIdState] = useState<string>(AI_MODELS[0].id);
  const [cached, setCached] = useState<boolean | null>(null);
  const [model, setModel] = useState<ModelState>({ kind: "idle" });
  const engineRef = useRef<WebWorkerMLCEngine | null>(null);
  const loadedIdRef = useRef<string | null>(null);

  // WebGPU check, and the model the PM picked last time.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(MODEL_KEY);
      if (saved && AI_MODELS.some((m) => m.id === saved)) setModelIdState(saved);
    } catch {
      // localStorage unavailable: keep the default
    }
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

  // Free the GPU memory when the page goes away.
  useEffect(() => () => void engineRef.current?.unload(), []);

  const setModelId = useCallback((id: string) => {
    setModelIdState(id);
    try {
      localStorage.setItem(MODEL_KEY, id);
    } catch {
      // not saved: fine
    }
  }, []);

  /** The loaded model, loading it first (after the PM confirms a download). Null if declined or failed. */
  const ensureEngine = useCallback(async (): Promise<WebWorkerMLCEngine | null> => {
    if (engineRef.current && loadedIdRef.current === modelId) return engineRef.current;
    const info = AI_MODELS.find((m) => m.id === modelId) ?? AI_MODELS[0];
    // A click before the cache check above has answered would otherwise ask
    // to download a model that's already here: ask the cache now.
    const have = cached ?? (await import("@mlc-ai/web-llm").then((w) => w.hasModelInCache(modelId)).catch(() => false));
    if (!have && !(await confirmAction(`This downloads the AI model (${info.size}) into this browser, once. Later drafts use the saved copy. Continue?`, { confirmLabel: "Download" }))) return null;
    setModel({ kind: "loading", progress: 0, text: "Starting…" });
    try {
      await engineRef.current?.unload();
      const webllm = await import("@mlc-ai/web-llm");
      const worker = new Worker(new URL("./web-llm.worker.ts", import.meta.url), { type: "module" });
      const engine = await webllm.CreateWebWorkerMLCEngine(worker, modelId, {
        initProgressCallback: (r) => setModel({ kind: "loading", progress: r.progress, text: r.text }),
      });
      engineRef.current = engine;
      loadedIdRef.current = modelId;
      setModel({ kind: "ready" });
      setCached(true);
      return engine;
    } catch (e) {
      setModel({ kind: "error", message: errorText(e, "The model didn't load.") });
      return null;
    }
  }, [cached, modelId]);

  const removeModel = useCallback(async () => {
    if (!(await confirmAction("Remove the downloaded AI model from this browser? The next draft downloads it again."))) return;
    await engineRef.current?.unload();
    engineRef.current = null;
    loadedIdRef.current = null;
    const webllm = await import("@mlc-ai/web-llm");
    await webllm.deleteModelAllInfoInCache(modelId);
    setModel({ kind: "idle" });
    setCached(false);
  }, [modelId]);

  const interrupt = useCallback(() => void engineRef.current?.interruptGenerate(), []);

  return { gpu, modelId, setModelId, cached, model, ensureEngine, removeModel, interrupt };
}

/** Download / load progress, for any page using useWebLlm. */
export function ModelProgress({ model }: { model: ModelState }) {
  if (model.kind === "loading")
    return (
      <div className="mt-2">
        <div className="h-2 w-full overflow-hidden rounded bg-slate-100">
          <div className="h-2 bg-brand-500 transition-all" style={{ width: `${Math.round(model.progress * 100)}%` }} />
        </div>
        <p className="mt-1 text-xs text-slate-500">{model.text}</p>
      </div>
    );
  if (model.kind === "error") return <p className="mt-2 text-xs text-risk-600">The AI model didn&apos;t load: {model.message}</p>;
  return null;
}
