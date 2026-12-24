"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { formatDate, toDateInputValue } from "@/lib/format";
import { canMarkDone, canReschedule, quickDates, type WorkSource } from "@/lib/my-work";
import { CompleteWithEvidenceButton } from "@/components/checklist/complete-with-evidence";
import { markReminderDone, rescheduleReminder, snoozeReminder, unsnoozeReminder } from "./actions";
import { errorText } from "@/lib/user-error";
import { GLASS_CARD } from "@/components/ui/dashboard";

const small = "rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

/** Done · Reschedule · Snooze, in one click each, on a My Work row. */
export function ReminderQuickActions({ source, entityId, itemText, canEdit = true }: { source: WorkSource; entityId: string; itemText: string; canEdit?: boolean }) {
  const [menu, setMenu] = useState<"none" | "reschedule" | "snooze">("none");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const today = new Date();

  const run = (fn: () => Promise<void>) =>
    startTransition(async () => {
      setError(null);
      try {
        await fn();
        setMenu("none");
      } catch (e) {
        setError(errorText(e));
      }
    });

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center justify-end gap-1">
        {canEdit && source === "CHECKLIST" && <CompleteWithEvidenceButton itemId={entityId} itemText={itemText} today={toDateInputValue(today) ?? ""} />}
        {canEdit && canMarkDone(source) && (
          <button type="button" className={small} disabled={pending} onClick={() => run(() => markReminderDone(source, entityId))}>
            Done
          </button>
        )}
        {canEdit && canReschedule(source) && (
          <button type="button" className={small} disabled={pending} onClick={() => setMenu(menu === "reschedule" ? "none" : "reschedule")}>
            Reschedule
          </button>
        )}
        <button type="button" className={small} disabled={pending} onClick={() => setMenu(menu === "snooze" ? "none" : "snooze")}>
          Snooze
        </button>
      </div>
      {menu !== "none" && (
        <DatePickerPopover
          title={menu === "reschedule" ? "Move the due date to" : "Hide it from My Work until"}
          minDate={menu === "reschedule" ? today : new Date(today.getTime() + 86_400_000)}
          pending={pending}
          onPick={(d) => run(() => (menu === "reschedule" ? rescheduleReminder(source, entityId, d) : snoozeReminder(source, entityId, d)))}
          onClose={() => setMenu("none")}
        />
      )}
      {error && <p className="mt-1 text-right text-[11px] text-risk-600">{error}</p>}
    </div>
  );
}

function DatePickerPopover({ title, minDate, pending, onPick, onClose }: { title: string; minDate: Date; pending: boolean; onPick: (date: string) => void; onClose: () => void }) {
  const [custom, setCustom] = useState("");
  const min = toDateInputValue(minDate) ?? "";
  return (
    <div className="absolute right-0 z-30 mt-1 w-56 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-left shadow-lg">
      <p className="text-xs font-medium text-slate-700">{title}</p>
      <div className="space-y-1">
        {quickDates(new Date()).map((q) => (
          <button
            key={q.label}
            type="button"
            disabled={pending}
            onClick={() => onPick(toDateInputValue(q.date) ?? "")}
            className="flex w-full justify-between rounded-md px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
          >
            <span>{q.label}</span>
            <span className="text-slate-400">{formatDate(q.date)}</span>
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        <input type="date" min={min} value={custom} onChange={(e) => setCustom(e.target.value)} className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-xs" />
        <button type="button" className={small} disabled={pending || !custom} onClick={() => onPick(custom)}>
          Set
        </button>
      </div>
      <button type="button" className="text-[11px] text-slate-400 hover:text-slate-600" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

export function SnoozedList({ items }: { items: { source: WorkSource; entityId: string; itemText: string; contextLabel: string; snoozedUntil: Date }[] }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useActionTransition();
  if (items.length === 0) return null;
  return (
    <div className={GLASS_CARD}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-slate-700">
        <span>Snoozed ({items.length})</span>
        <span className="text-xs text-slate-400">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {items.map((i) => (
            <li key={`${i.source}|${i.entityId}`} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
              <span className="min-w-0 truncate text-slate-700">
                {i.itemText} <span className="text-slate-400">· {i.contextLabel} · back on {formatDate(i.snoozedUntil)}</span>
              </span>
              <button type="button" className={small} disabled={pending} onClick={() => startTransition(() => unsnoozeReminder(i.source, i.entityId))}>
                Show again
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
