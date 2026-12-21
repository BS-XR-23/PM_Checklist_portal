"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { runJobNow, sendTestEmail, sendTestError } from "./actions";
import { errorText } from "@/lib/user-error";

export function RunJobButton({ name, label }: { name: string; label: string }) {
  const [pending, startTransition] = useActionTransition();
  const [result, setResult] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          window.confirm(`Run "${label}" now? It acts on live data (creates alerts, sends emails).`) &&
          startTransition(async () => {
            try {
              const o = await runJobNow(name);
              setResult(`${o.status}: ${o.message}`);
            } catch (e) {
              setResult(errorText(e, "Failed."));
            }
          })
        }
        className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        {pending ? "Running…" : "Run now"}
      </button>
      {result && <p className="max-w-xs text-right text-xs text-slate-500">{result}</p>}
    </div>
  );
}

export function TestEmailButton() {
  const [pending, startTransition] = useActionTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(async () => setResult(await sendTestEmail()))}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Sending…" : "Send me a test email"}
      </button>
      {result && <p className={`text-xs ${result.ok ? "text-emerald-700" : "text-red-600"}`}>{result.message}</p>}
    </div>
  );
}

export function TestErrorButton() {
  const [pending, startTransition] = useActionTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(async () => setResult(await sendTestError()))}
        className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        {pending ? "Sending…" : "Send a test error"}
      </button>
      {result && <p className={`text-xs ${result.ok ? "text-emerald-700" : "text-red-600"}`}>{result.message}</p>}
    </div>
  );
}
