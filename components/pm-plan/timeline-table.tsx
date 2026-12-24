"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import { InlineText, InlineDate, InlineSelect } from "@/components/ui/inline-edit";
import { STATUS_COLORS } from "@/lib/colors";
import { addTimelineRow, updateTimelineRow, deleteTimelineRow } from "@/app/projects/[projectId]/pm-plan/pmplan-actions";
import { TIMELINE_STATUSES } from "@/lib/pm-plan-rules";
import { confirmAction } from "@/components/ui/confirm-dialog";

export type TimelineRowData = {
  id: string;
  phase: string;
  start: string;
  end: string;
  status: string;
};


export function TimelineTable({ pmPlanId, projectId, rows }: { pmPlanId: string; projectId: string; rows: TimelineRowData[] }) {
  const [pending, startTransition] = useActionTransition();

  return (
    <div className="rounded-lg border border-slate-200 overflow-x-auto scroll-shadow-x">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2 font-medium min-w-[160px]">Phase</th>
            <th className="px-3 py-2 font-medium min-w-[130px]">Start</th>
            <th className="px-3 py-2 font-medium min-w-[130px]">End</th>
            <th className="px-3 py-2 font-medium min-w-[130px]">Status</th>
            <th className="px-3 py-2 font-medium w-8" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 last:border-0">
              <td className="px-3 py-1.5">
                <InlineText value={r.phase} onSave={(v) => updateTimelineRow(r.id, projectId, { phase: v })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineDate value={r.start || null} onSave={(v) => updateTimelineRow(r.id, projectId, { start: v ?? "" })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineDate value={r.end || null} onSave={(v) => updateTimelineRow(r.id, projectId, { end: v ?? "" })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineSelect
                  value={r.status}
                  options={TIMELINE_STATUSES}
                  onSave={(v) => updateTimelineRow(r.id, projectId, { status: v })}
                  style={{ backgroundColor: STATUS_COLORS[r.status === "Completed" ? "COMPLETED" : r.status === "In Progress" ? "IN_PROGRESS" : "NOT_STARTED"].bg }}
                />
              </td>
              <td className="px-3 py-1.5">
                <button
                  onClick={() => void confirmAction(`Delete "${r.phase || "this row"}"? This can't be undone.`).then((ok) => ok && startTransition(() => deleteTimelineRow(r.id, projectId)))}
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
        onClick={() => startTransition(() => addTimelineRow(pmPlanId, projectId))}
        disabled={pending}
        className="w-full text-left px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 border-t border-slate-100"
      >
        + Add phase
      </button>
    </div>
  );
}
