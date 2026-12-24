"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import clsx from "clsx";
import { InlineText, InlineSelect } from "@/components/ui/inline-edit";
import { addGateRow, updateGateRow, deleteGateRow, seedDefaultGateRows } from "@/app/projects/[projectId]/pm-plan/pmplan-actions";
import { GATE_STATUSES } from "@/lib/pm-plan-rules";
import { confirmAction } from "@/components/ui/confirm-dialog";

export type GateRowData = {
  id: string;
  gate: string;
  requiredEvidence: string;
  exitCondition: string;
  status: string;
};


const STATUS_STYLE: Record<string, string> = {
  "Not Started": "bg-slate-100 text-slate-500",
  "In Progress": "bg-warn-50 text-warn-700",
  Approved: "bg-good-50 text-good-700",
};

export function GateTable({ pmPlanId, projectId, rows }: { pmPlanId: string; projectId: string; rows: GateRowData[] }) {
  const [pending, startTransition] = useActionTransition();

  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center space-y-2">
        <p className="text-sm text-slate-500">No gates yet.</p>
        <button
          onClick={() => startTransition(() => seedDefaultGateRows(pmPlanId, projectId))}
          disabled={pending}
          className="rounded-md bg-brand-600 text-white text-xs font-medium px-3 py-1.5 hover:bg-brand-700 disabled:opacity-50"
        >
          Load standard PMO gates (G0–G6)
        </button>
        <button
          onClick={() => startTransition(() => addGateRow(pmPlanId, projectId))}
          disabled={pending}
          className="block mx-auto text-xs font-medium text-slate-500 hover:text-slate-700"
        >
          or add one manually
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200 overflow-x-auto scroll-shadow-x">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2 font-medium min-w-[140px]">Gate</th>
            <th className="px-3 py-2 font-medium min-w-[200px]">Required Evidence</th>
            <th className="px-3 py-2 font-medium min-w-[200px]">Exit Condition</th>
            <th className="px-3 py-2 font-medium min-w-[120px]">Status</th>
            <th className="px-3 py-2 font-medium w-8" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 last:border-0">
              <td className="px-3 py-1.5">
                <InlineText value={r.gate} onSave={(v) => updateGateRow(r.id, projectId, { gate: v })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineText value={r.requiredEvidence} onSave={(v) => updateGateRow(r.id, projectId, { requiredEvidence: v })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineText value={r.exitCondition} onSave={(v) => updateGateRow(r.id, projectId, { exitCondition: v })} />
              </td>
              <td className="px-3 py-1.5">
                <span className={clsx("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[r.status] ?? "bg-slate-100 text-slate-500")}>
                  <InlineSelect
                    value={r.status}
                    options={GATE_STATUSES}
                    onSave={(v) => updateGateRow(r.id, projectId, { status: v })}
                    className="bg-transparent border-0 text-xs font-medium focus:ring-0 p-0"
                  />
                </span>
              </td>
              <td className="px-3 py-1.5">
                <button
                  onClick={() => void confirmAction(`Delete "${r.gate || "this row"}"? This can't be undone.`).then((ok) => ok && startTransition(() => deleteGateRow(r.id, projectId)))}
                  disabled={pending}
                  className="text-slate-300 hover:text-risk-600 disabled:opacity-50"
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        onClick={() => startTransition(() => addGateRow(pmPlanId, projectId))}
        disabled={pending}
        className="w-full text-left px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 border-t border-slate-100"
      >
        + Add gate
      </button>
    </div>
  );
}
