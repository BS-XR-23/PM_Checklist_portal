"use client";

import { useEffect, useRef, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { InlineText } from "@/components/ui/inline-edit";
import { IconPencil, IconTrash } from "@/components/layout/icons";
import { updateTemplateItem, deleteTemplateItem, moveTemplateItem } from "./template-actions";
import { PROJECT_TYPES, PROJECT_TYPE_LABELS } from "@/lib/schedule";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

/** A role from Settings → Project roles that template items can name as their owner. */
export type OwnerRoleOption = { key: string; name: string; isActive: boolean };

export type TemplateItemRowData = {
  id: string;
  order: number;
  itemText: string;
  isRecurring: boolean;
  dueAnchor: string | null;
  dueOffsetDays: number | null;
  ownerRole: string | null;
  notApplicableFor: string[];
};

export function TemplateItemRow({
  item,
  index,
  isFirst,
  isLast,
  ownerRoles,
}: {
  item: TemplateItemRowData;
  ownerRoles: OwnerRoleOption[];
  /** Display position within its section, e.g. "1.3" — section# + item#. */
  index: string;
  isFirst: boolean;
  isLast: boolean;
}) {
  const [pending, startTransition] = useActionTransition();
  const itemTextRef = useRef<HTMLTableCellElement>(null);

  return (
    <tr className="border-b border-slate-100 last:border-0">
      <td className="px-4 py-2 text-xs text-slate-400 align-top">{index}</td>
      <td className="px-4 py-2 align-top" ref={itemTextRef}>
        <InlineText value={item.itemText} onSave={(v) => updateTemplateItem(item.id, { itemText: v })} />
        <ScheduleControls item={item} ownerRoles={ownerRoles} />
      </td>
      <td className="px-4 py-2 align-top">
        <span
          className={
            item.isRecurring
              ? "inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700"
              : "inline-flex items-center rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-600"
          }
          title={item.isRecurring ? "Recurring cadence item — excluded from completion % and stage progress" : undefined}
        >
          {item.isRecurring ? "Recurring" : "Task"}
        </span>
      </td>
      <td className="px-4 py-2 align-top">
        <div className="flex items-center gap-2">
          <div className="flex flex-col shrink-0">
            <button
              onClick={() => startTransition(() => moveTemplateItem(item.id, "up"))}
              disabled={pending || isFirst}
              title="Move up"
              className="text-slate-300 hover:text-slate-700 disabled:opacity-30 leading-none text-[10px]"
            >
              ▲
            </button>
            <button
              onClick={() => startTransition(() => moveTemplateItem(item.id, "down"))}
              disabled={pending || isLast}
              title="Move down"
              className="text-slate-300 hover:text-slate-700 disabled:opacity-30 leading-none text-[10px]"
            >
              ▼
            </button>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() => startTransition(() => updateTemplateItem(item.id, { isRecurring: !item.isRecurring }))}
            title={item.isRecurring ? "Make a one-off item (counts toward completion)" : "Mark as recurring cadence item"}
            aria-pressed={item.isRecurring}
            className={
              item.isRecurring
                ? "rounded p-1 text-violet-600 bg-violet-50 hover:bg-violet-100 text-xs leading-none disabled:opacity-50"
                : "rounded p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xs leading-none disabled:opacity-50"
            }
          >
            ↻
          </button>
          <button
            type="button"
            onClick={() => itemTextRef.current?.querySelector("input")?.focus()}
            title="Edit item text"
            className="rounded p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <IconPencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={async () => {
              if (!(await confirmAction(`Delete "${item.itemText}"? This can't be undone.`))) return;
              startTransition(() => deleteTemplateItem(item.id));
            }}
            title="Delete template item"
            className="rounded p-1 text-slate-400 hover:text-risk-600 hover:bg-risk-50 disabled:opacity-50"
          >
            <IconTrash className="h-3.5 w-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
}

const selectClass = "rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-600 focus:outline-none focus:ring-1 focus:ring-slate-300";

/**
 * Due rule, default owner role and project-type exclusions — what the New
 * Project wizard and a project's Setup tab use to schedule and assign this
 * item (lib/schedule.ts). Changes affect projects scheduled afterwards.
 */
function ScheduleControls({ item, ownerRoles }: { item: TemplateItemRowData; ownerRoles: OwnerRoleOption[] }) {
  const [pending, startTransition] = useActionTransition();
  const [days, setDays] = useState(item.dueOffsetDays === null ? "" : String(Math.abs(item.dueOffsetDays)));
  const [direction, setDirection] = useState<"after" | "before">((item.dueOffsetDays ?? 0) < 0 ? "before" : "after");
  useEffect(() => {
    setDays(item.dueOffsetDays === null ? "" : String(Math.abs(item.dueOffsetDays)));
    setDirection((item.dueOffsetDays ?? 0) < 0 ? "before" : "after");
  }, [item.dueOffsetDays]);

  const save = (data: Parameters<typeof updateTemplateItem>[1]) =>
    startTransition(async () => {
      try {
        await updateTemplateItem(item.id, data);
      } catch (e) {
        window.alert(errorText(e, "Couldn't save that."));
      }
    });
  const saveOffset = (rawDays: string, dir: "after" | "before") => {
    const n = rawDays.trim() === "" ? null : Math.round(Number(rawDays));
    if (n !== null && Number.isNaN(n)) return;
    save({ dueOffsetDays: n === null ? null : dir === "before" ? -n : n });
  };

  return (
    <div className={`mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 ${pending ? "opacity-60" : ""}`}>
      {item.isRecurring ? (
        <span className="text-slate-400">No due date (recurring)</span>
      ) : (
        <span className="inline-flex items-center gap-1">
          Due
          {item.dueAnchor ? (
            <>
              <input
                type="number"
                min={0}
                max={730}
                value={days}
                aria-label="Days"
                onChange={(e) => setDays(e.target.value)}
                onBlur={() => saveOffset(days, direction)}
                className="w-12 rounded border border-slate-200 px-1 py-0.5 text-[11px]"
              />
              days
              <select
                aria-label="Before or after"
                value={direction}
                onChange={(e) => {
                  const dir = e.target.value as "after" | "before";
                  setDirection(dir);
                  saveOffset(days, dir);
                }}
                className={selectClass}
              >
                <option value="after">after</option>
                <option value="before">before</option>
              </select>
            </>
          ) : null}
          <select
            aria-label="Due date counts from"
            value={item.dueAnchor ?? ""}
            onChange={(e) => save({ dueAnchor: e.target.value || null, ...(e.target.value && item.dueOffsetDays === null ? { dueOffsetDays: 0 } : {}) })}
            className={selectClass}
          >
            <option value="">no automatic date</option>
            <option value="START">project start</option>
            <option value="END">project end</option>
          </select>
        </span>
      )}
      <span className="inline-flex items-center gap-1">
        Owner
        <select aria-label="Default owner role" value={item.ownerRole ?? ""} onChange={(e) => save({ ownerRole: e.target.value || null })} className={selectClass}>
          <option value="">none</option>
          {ownerRoles
            .filter((r) => r.isActive || r.key === item.ownerRole)
            .map((r) => (
              <option key={r.key} value={r.key}>
                {r.name}
                {r.isActive ? "" : " (retired)"}
              </option>
            ))}
          {item.ownerRole && !ownerRoles.some((r) => r.key === item.ownerRole) && <option value={item.ownerRole}>{item.ownerRole}</option>}
        </select>
      </span>
      <span className="inline-flex items-center gap-1">
        N/A for
        {PROJECT_TYPES.map((t) => {
          const on = item.notApplicableFor.includes(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              title={on ? `Marked N/A on ${PROJECT_TYPE_LABELS[t]} projects` : `Applies to ${PROJECT_TYPE_LABELS[t]} projects`}
              onClick={() => save({ notApplicableFor: on ? item.notApplicableFor.filter((x) => x !== t) : [...item.notApplicableFor, t] })}
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${on ? "bg-slate-700 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}
            >
              {PROJECT_TYPE_LABELS[t]}
            </button>
          );
        })}
      </span>
    </div>
  );
}
