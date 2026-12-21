"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import { saveUsdToBdtRate } from "./actions";
import { errorText } from "@/lib/user-error";

export function FxRateForm({ current }: { current: number }) {
  const router = useRouter();
  const [value, setValue] = useState(String(current));
  const [pending, startTransition] = useActionTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setResult(null);
        startTransition(async () => {
          try {
            const r = await saveUsdToBdtRate(value);
            setResult(r);
            if (r.ok) router.refresh();
          } catch (err) {
            setResult({ ok: false, message: errorText(err, "Saving failed.") });
          }
        });
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
        Taka per US dollar
        <span className="flex items-center gap-2 text-sm font-normal text-slate-700">
          1 USD =
          <input
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-28 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            aria-label="Taka per US dollar"
          />
          BDT
        </span>
      </label>
      <button
        type="submit"
        disabled={pending || value.trim() === String(current)}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Saving…" : "Save"}
      </button>
      {result && <p className={`w-full text-xs ${result.ok ? "text-emerald-700" : "text-red-600"}`}>{result.message}</p>}
    </form>
  );
}
