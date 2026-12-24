"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import { InlineText } from "@/components/ui/inline-edit";
import { PersonPicker } from "@/components/resourcing/person-picker";
import { formatShortDate } from "@/lib/format";
import { addCommsRow, updateCommsRow, deleteCommsRow } from "@/app/projects/[projectId]/pm-plan/pmplan-actions";
import { confirmAction } from "@/components/ui/confirm-dialog";

export type CommsRowData = {
  id: string;
  audience: string;
  frequency: string;
  channel: string;
  content: string;
  personId: string | null;
  updatedAt: Date | string;
};

export function CommsTable({
  pmPlanId,
  projectId,
  rows,
  people,
}: {
  pmPlanId: string;
  projectId: string;
  rows: CommsRowData[];
  people: { id: string; name: string }[];
}) {
  const [pending, startTransition] = useActionTransition();

  return (
    <div className="rounded-lg border border-slate-200 overflow-x-auto scroll-shadow-x">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2 font-medium min-w-[120px]">Audience</th>
            <th className="px-3 py-2 font-medium min-w-[160px]">Stakeholder</th>
            <th className="px-3 py-2 font-medium min-w-[110px]">Frequency</th>
            <th className="px-3 py-2 font-medium min-w-[120px]">Channel</th>
            <th className="px-3 py-2 font-medium min-w-[240px]">Content</th>
            <th className="px-3 py-2 font-medium min-w-[110px]">Last Updated</th>
            <th className="px-3 py-2 font-medium w-8" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 last:border-0">
              <td className="px-3 py-1.5">
                <InlineText value={r.audience} onSave={(v) => updateCommsRow(r.id, projectId, { audience: v })} />
              </td>
              <td className="px-3 py-1.5">
                <PersonPicker personId={r.personId} legacyText={null} people={people} onSave={(personId) => updateCommsRow(r.id, projectId, { personId })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineText value={r.frequency} onSave={(v) => updateCommsRow(r.id, projectId, { frequency: v })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineText value={r.channel} onSave={(v) => updateCommsRow(r.id, projectId, { channel: v })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineText value={r.content} onSave={(v) => updateCommsRow(r.id, projectId, { content: v })} />
              </td>
              <td className="px-3 py-1.5 text-xs text-slate-500 whitespace-nowrap">{formatShortDate(r.updatedAt)}</td>
              <td className="px-3 py-1.5">
                <button
                  onClick={() => void confirmAction(`Delete "${r.audience || "this row"}"? This can't be undone.`).then((ok) => ok && startTransition(() => deleteCommsRow(r.id, projectId)))}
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
        onClick={() => startTransition(() => addCommsRow(pmPlanId, projectId))}
        disabled={pending}
        className="w-full text-left px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 border-t border-slate-100"
      >
        + Add row
      </button>
    </div>
  );
}
