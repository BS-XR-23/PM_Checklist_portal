"use client";

import { useCallback, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import { errorText } from "@/lib/user-error";

/** Row selection for bulk edit. */
export function useSelection() {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggle = useCallback((id: string) => {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  const setMany = useCallback((ids: string[], on: boolean) => {
    setSelected((s) => {
      const n = new Set(s);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });
  }, []);
  const clear = useCallback(() => setSelected(new Set()), []);
  return { selected, toggle, setMany, clear, has: (id: string) => selected.has(id) };
}

export type Selection = ReturnType<typeof useSelection>;

/** The header checkbox: all of these rows on or off. */
export function SelectAllBox({ selection, ids, label = "Select all rows shown" }: { selection: Selection; ids: string[]; label?: string }) {
  const on = ids.length > 0 && ids.every((id) => selection.has(id));
  const some = !on && ids.some((id) => selection.has(id));
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={on}
      ref={(el) => {
        if (el) el.indeterminate = some;
      }}
      onChange={() => selection.setMany(ids, !on)}
      className="h-3.5 w-3.5 cursor-pointer"
    />
  );
}

export function SelectBox({ selection, id }: { selection: Selection; id: string }) {
  return <input type="checkbox" aria-label="Select row" checked={selection.has(id)} onChange={() => selection.toggle(id)} className="h-3.5 w-3.5 cursor-pointer" />;
}

export type BulkField =
  | { key: string; label: string; kind: "select"; options: { value: string; label: string }[] }
  | { key: string; label: string; kind: "date"; clearable?: boolean };

const KEEP = "__keep__";
const NONE = "__none__";

/**
 * The bar that appears when rows are selected: pick new values for any of the
 * fields (the rest stay as they are) and apply to every selected row.
 * A select's "None" option sends null (unassign, back to backlog).
 */
export function BulkEditBar({
  selection,
  noun,
  fields,
  onApply,
}: {
  selection: Selection;
  noun: string;
  fields: BulkField[];
  onApply: (ids: string[], patch: Record<string, string | null>) => Promise<{ updated: number; failed: string[] }>;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const count = selection.selected.size;
  if (count === 0 && !message) return null;

  const patch: Record<string, string | null> = {};
  for (const f of fields) {
    const v = values[f.key];
    if (v === undefined || v === KEEP || v === "") continue;
    patch[f.key] = v === NONE ? null : v;
  }
  const apply = () =>
    startTransition(async () => {
      setError(null);
      setMessage(null);
      try {
        const r = await onApply(Array.from(selection.selected), patch);
        setMessage(`Updated ${r.updated} ${noun}${r.failed.length ? `; ${r.failed.length} couldn't be: ${r.failed.slice(0, 3).join("; ")}${r.failed.length > 3 ? "…" : ""}` : ""}.`);
        selection.clear();
        setValues({});
        router.refresh();
      } catch (e) {
        setError(errorText(e, "Something went wrong."));
      }
    });

  return (
    <div className="sticky bottom-3 z-30 mx-auto flex max-w-5xl flex-wrap items-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 shadow-lg">
      {count > 0 ? (
        <>
          <span className="text-sm font-medium text-slate-800">
            {count} selected
          </span>
          {fields.map((f) =>
            f.kind === "select" ? (
              <label key={f.key} className="flex items-center gap-1.5 text-xs text-slate-600">
                {f.label}
                <select value={values[f.key] ?? KEEP} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                  <option value={KEEP}>Keep</option>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value === "" ? NONE : o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label key={f.key} className="flex items-center gap-1.5 text-xs text-slate-600">
                {f.label}
                <input type="date" value={values[f.key] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
              </label>
            )
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50" disabled={pending} onClick={() => selection.clear()}>
              Clear
            </button>
            <button
              type="button"
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              disabled={pending || Object.keys(patch).length === 0}
              onClick={apply}
            >
              {pending ? "Applying…" : `Apply to ${count}`}
            </button>
          </div>
        </>
      ) : (
        <>
          <span className="text-sm text-emerald-700">{message}</span>
          <button type="button" className="ml-auto text-xs text-slate-500 hover:text-slate-700" onClick={() => setMessage(null)}>
            Dismiss
          </button>
        </>
      )}
      {error && <p className="basis-full text-xs text-risk-600">{error}</p>}
    </div>
  );
}
