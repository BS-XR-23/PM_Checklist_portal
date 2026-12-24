"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import { InlineText, InlineSelect } from "@/components/ui/inline-edit";
import { PersonPicker } from "@/components/resourcing/person-picker";
import { STAKEHOLDER_INFLUENCE_LEVELS, STAKEHOLDER_INTEREST_LEVELS } from "@/lib/constants";
import { formatShortDate } from "@/lib/format";
import { addStakeholderRow, updateStakeholderRow, deleteStakeholderRow } from "@/app/projects/[projectId]/pm-plan/pmplan-actions";
import { confirmAction } from "@/components/ui/confirm-dialog";

export type StakeholderRowData = {
  id: string;
  stakeholder: string;
  personId: string | null;
  role: string;
  responsibility: string;
  accessRequired: string;
  influence: string;
  interest: string;
  updatedAt: Date | string;
};

export function StakeholdersTable({
  pmPlanId,
  projectId,
  rows,
  people,
}: {
  pmPlanId: string;
  projectId: string;
  rows: StakeholderRowData[];
  people: { id: string; name: string }[];
}) {
  const [pending, startTransition] = useActionTransition();

  return (
    <div className="rounded-lg border border-slate-200 overflow-x-auto scroll-shadow-x">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <th className="px-3 py-2 font-medium min-w-[140px]">Stakeholder</th>
            <th className="px-3 py-2 font-medium min-w-[160px]">Linked Person</th>
            <th className="px-3 py-2 font-medium min-w-[120px]">Role</th>
            <th className="px-3 py-2 font-medium min-w-[200px]">Responsibility</th>
            <th className="px-3 py-2 font-medium min-w-[140px]">Access Required</th>
            <th className="px-3 py-2 font-medium min-w-[100px]">Influence</th>
            <th className="px-3 py-2 font-medium min-w-[100px]">Interest</th>
            <th className="px-3 py-2 font-medium min-w-[110px]">Last Updated</th>
            <th className="px-3 py-2 font-medium w-8" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-slate-50 last:border-0">
              <td className="px-3 py-1.5">
                <InlineText value={r.stakeholder} onSave={(v) => updateStakeholderRow(r.id, projectId, { stakeholder: v })} />
              </td>
              <td className="px-3 py-1.5">
                <PersonPicker personId={r.personId} legacyText={null} people={people} onSave={(personId) => updateStakeholderRow(r.id, projectId, { personId })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineText value={r.role} onSave={(v) => updateStakeholderRow(r.id, projectId, { role: v })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineText value={r.responsibility} onSave={(v) => updateStakeholderRow(r.id, projectId, { responsibility: v })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineText value={r.accessRequired} onSave={(v) => updateStakeholderRow(r.id, projectId, { accessRequired: v })} />
              </td>
              <td className="px-3 py-1.5">
                <InlineSelect
                  value={r.influence}
                  options={STAKEHOLDER_INFLUENCE_LEVELS}
                  onSave={(v) => updateStakeholderRow(r.id, projectId, { influence: v })}
                />
              </td>
              <td className="px-3 py-1.5">
                <InlineSelect
                  value={r.interest}
                  options={STAKEHOLDER_INTEREST_LEVELS}
                  onSave={(v) => updateStakeholderRow(r.id, projectId, { interest: v })}
                />
              </td>
              <td className="px-3 py-1.5 text-xs text-slate-500 whitespace-nowrap">{formatShortDate(r.updatedAt)}</td>
              <td className="px-3 py-1.5">
                <button
                  onClick={() => void confirmAction(`Delete "${r.stakeholder || "this row"}"? This can't be undone.`).then((ok) => ok && startTransition(() => deleteStakeholderRow(r.id, projectId)))}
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
        onClick={() => startTransition(() => addStakeholderRow(pmPlanId, projectId))}
        disabled={pending}
        className="w-full text-left px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 border-t border-slate-100"
      >
        + Add stakeholder
      </button>
    </div>
  );
}
