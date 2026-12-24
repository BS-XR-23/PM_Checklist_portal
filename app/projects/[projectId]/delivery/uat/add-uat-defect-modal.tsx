"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { createUatDefect } from "./uat-actions";
import { DIALOG_BACKDROP } from "@/components/ui/dashboard";

export function AddUatDefectModal({ projectId, cases }: { projectId: string; cases: { id: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [uatCaseId, setUatCaseId] = useState("");
  const [pending, startTransition] = useActionTransition();

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="rounded-md bg-brand-600 text-white text-xs font-medium px-3 py-1.5 hover:bg-brand-700">
        + Log Defect
      </button>
    );
  }

  return (
    <div className={DIALOG_BACKDROP}>
      <div className="m-auto bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-3">
        <h3 className="text-lg font-bold text-slate-900">Log UAT Defect</h3>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Title</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Checkout button unresponsive on Safari" className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm" />
        </div>
        {cases.length > 0 && (
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Related Test Case</label>
            <select value={uatCaseId} onChange={(e) => setUatCaseId(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">—</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={() => setOpen(false)} disabled={pending} className="rounded-md border border-slate-300 text-slate-600 text-sm font-medium px-3 py-1.5 hover:bg-slate-50 bg-white">
            Cancel
          </button>
          <button
            onClick={() =>
              startTransition(async () => {
                await createUatDefect(projectId, { title: title.trim() || "New Defect", uatCaseId: uatCaseId || null });
                setOpen(false);
                setTitle("");
                setUatCaseId("");
              })
            }
            disabled={pending || !title.trim()}
            className="rounded-md bg-brand-600 text-white text-sm font-medium px-3 py-1.5 hover:bg-brand-700 disabled:opacity-50"
          >
            {pending ? "Logging..." : "Log Defect"}
          </button>
        </div>
      </div>
    </div>
  );
}
