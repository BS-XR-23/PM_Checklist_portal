"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { ITEM_STATUSES, type ItemStatus } from "@/lib/constants";
import { STATUS_COLORS } from "@/lib/colors";
import { toDateInputValue } from "@/lib/format";
import { tpmOverrideChecklistItem } from "@/app/projects/[projectId]/checklist-actions";
import { errorText } from "@/lib/user-error";
import { DIALOG_BACKDROP } from "@/components/ui/dashboard";

export function TpmOverrideChecklistModal({
  item,
  people,
}: {
  item: {
    id: string;
    itemText: string;
    ownerPersonId: string | null;
    plannedDate: Date | null;
    actualDate: Date | null;
    link: string | null;
    status: string;
    notes: string | null;
  };
  people: { id: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [ownerPersonId, setOwnerPersonId] = useState(item.ownerPersonId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [plannedDate, setPlannedDate] = useState(toDateInputValue(item.plannedDate) ?? "");
  const [actualDate, setActualDate] = useState(toDateInputValue(item.actualDate) ?? "");
  const [link, setLink] = useState(item.link ?? "");
  const [status, setStatus] = useState(item.status);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useActionTransition();

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        title="TPM override — edits this PM's data directly, logged distinctly"
        className="text-xs font-medium text-warn-700 bg-warn-50 border border-warn-200 rounded px-2 py-1 hover:bg-warn-100 whitespace-nowrap"
      >
        Override
      </button>
    );
  }

  return (
    <div className={DIALOG_BACKDROP}>
      <div className="m-auto bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900">TPM Override</h3>
          <p className="text-xs text-slate-500 mt-0.5">{item.itemText}</p>
        </div>

        <div className="rounded-md bg-warn-50 border border-warn-200 px-3 py-2 text-xs text-warn-800">
          This edits the PM&apos;s data directly. It will be logged and shown as a distinct &quot;TPM Override&quot;
          in the Activity log — never blended in as if the PM made the change.
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Owner</label>
            <select value={ownerPersonId} onChange={(e) => setOwnerPersonId(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">— Unassigned —</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
              style={{ backgroundColor: STATUS_COLORS[status as ItemStatus].bg, color: STATUS_COLORS[status as ItemStatus].text }}
            >
              {ITEM_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_COLORS[s].label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Planned Date</label>
            <input type="date" value={plannedDate} onChange={(e) => setPlannedDate(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Actual Date</label>
            <input type="date" value={actualDate} onChange={(e) => setActualDate(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm" />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Link</label>
          <input value={link} onChange={(e) => setLink(e.target.value)} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Notes</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Reason for override *</label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            required
            placeholder="Why is a TPM changing this instead of the PM?"
            className="w-full rounded border border-warn-300 px-2 py-1.5 text-sm"
          />
        </div>

        {error && <p className="text-xs text-risk-600">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button
            onClick={() => setOpen(false)}
            disabled={pending}
            className="rounded-md border border-slate-300 text-slate-600 text-sm font-medium px-3 py-1.5 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  await tpmOverrideChecklistItem(
                    item.id,
                    { ownerPersonId: ownerPersonId || null, plannedDate: plannedDate || null, actualDate: actualDate || null, link, status: status as ItemStatus, notes },
                    reason
                  );
                  setOpen(false);
                } catch (err) {
                  setError(errorText(err, "Failed to save the override."));
                }
              })
            }
            disabled={pending || !reason.trim()}
            className="rounded-md bg-warn-600 text-white text-sm font-medium px-3 py-1.5 hover:bg-warn-700 disabled:opacity-50"
          >
            {pending ? "Saving..." : "Save Override"}
          </button>
        </div>
      </div>
    </div>
  );
}
