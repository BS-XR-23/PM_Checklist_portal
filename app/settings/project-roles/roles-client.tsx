"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import clsx from "clsx";
import { InlineText } from "@/components/ui/inline-edit";
import { createProjectRole, moveProjectRole, updateProjectRole } from "./role-actions";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

export type RoleRow = {
  id: string;
  key: string;
  name: string;
  projectTypes: string[];
  isActive: boolean;
  templateItems: number;
  activeProjectRows: number;
};

type TypeOption = { key: string; label: string };


export function ProjectRolesClient({ rows, projectTypes }: { rows: RoleRow[]; projectTypes: TypeOption[] }) {
  const [showRetired, setShowRetired] = useState(false);
  const active = rows.filter((r) => r.isActive);
  const retired = rows.filter((r) => !r.isActive);

  return (
    <div className="space-y-4">
      <AddRoleForm projectTypes={projectTypes} />
      <div className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2.5 w-16">Order</th>
              <th className="px-3 py-2.5 min-w-[180px]">Role</th>
              <th className="px-3 py-2.5">New projects of these types start with it</th>
              <th className="px-3 py-2.5 w-32">Owns template items</th>
              <th className="px-3 py-2.5 w-28">On active projects</th>
              <th className="px-3 py-2.5 w-24" />
            </tr>
          </thead>
          <tbody>
            {active.map((r, i) => (
              <RoleTableRow key={r.id} row={r} projectTypes={projectTypes} isFirst={i === 0} isLast={i === active.length - 1} />
            ))}
          </tbody>
        </table>
      </div>
      {retired.length > 0 && (
        <div className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)]">
          <button type="button" onClick={() => setShowRetired((v) => !v)} className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-500 hover:text-slate-800">
            {showRetired ? "▾" : "▸"} {retired.length} retired role{retired.length === 1 ? "" : "s"} (not offered on staffing plans; existing rows keep them)
          </button>
          {showRetired && (
            <table className="w-full text-sm border-t border-slate-100">
              <tbody>
                {retired.map((r) => (
                  <RoleTableRow key={r.id} row={r} projectTypes={projectTypes} isFirst isLast />
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

function AddRoleForm({ projectTypes }: { projectTypes: TypeOption[] }) {
  const [name, setName] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          try {
            await createProjectRole({ name, projectTypes: types });
            setName("");
            setTypes([]);
          } catch (err) {
            setError(errorText(err));
          }
        });
      }}
      className="flex flex-wrap items-end gap-3 rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] p-4"
    >
      <label className="block flex-1 min-w-[200px]">
        <span className="mb-1 block text-xs font-medium text-slate-600">New role</span>
        <input
          required
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Solution Architect"
          className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm placeholder:text-slate-400"
        />
      </label>
      <fieldset className="flex flex-wrap items-center gap-3 text-sm text-slate-700">
        <legend className="mb-1 text-xs font-medium text-slate-600">New projects that start with it (optional)</legend>
        {projectTypes.map((t) => (
          <label key={t.key} className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={types.includes(t.key)} onChange={(e) => setTypes((c) => (e.target.checked ? [...c, t.key] : c.filter((x) => x !== t.key)))} />
            {t.label}
          </label>
        ))}
      </fieldset>
      <button type="submit" disabled={pending} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
        {pending ? "Adding…" : "Add role"}
      </button>
      {error && <p className="w-full text-xs text-risk-600">{error}</p>}
    </form>
  );
}

function RoleTableRow({ row, projectTypes, isFirst, isLast }: { row: RoleRow; projectTypes: TypeOption[]; isFirst: boolean; isLast: boolean }) {
  const [pending, startTransition] = useActionTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<void>) =>
    startTransition(async () => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(errorText(e));
      }
    });
  const arrow = "rounded px-1 text-slate-400 hover:text-slate-800 disabled:opacity-30";

  return (
    <tr className={clsx("border-t border-slate-100 align-top", pending && "opacity-60", !row.isActive && "text-slate-400")}>
      <td className="px-3 py-2.5 whitespace-nowrap">
        {row.isActive && (
          <>
            <button type="button" aria-label={`Move ${row.name} up`} disabled={isFirst || pending} onClick={() => run(() => moveProjectRole(row.id, "up"))} className={arrow}>
              ↑
            </button>
            <button type="button" aria-label={`Move ${row.name} down`} disabled={isLast || pending} onClick={() => run(() => moveProjectRole(row.id, "down"))} className={arrow}>
              ↓
            </button>
          </>
        )}
      </td>
      <td className="px-3 py-2.5">
        <InlineText value={row.name} onSave={(v) => updateProjectRole(row.id, { name: v })} />
        {error && <p className="mt-1 text-xs text-risk-600">{error}</p>}
      </td>
      <td className="px-3 py-2.5">
        <div className="flex flex-wrap gap-3">
          {projectTypes.map((t) => {
            const on = row.projectTypes.includes(t.key);
            return (
              <label key={t.key} className="inline-flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={on}
                  disabled={pending || !row.isActive}
                  onChange={() => run(() => updateProjectRole(row.id, { projectTypes: on ? row.projectTypes.filter((x) => x !== t.key) : [...row.projectTypes, t.key] }))}
                />
                {t.label}
              </label>
            );
          })}
        </div>
      </td>
      <td className="px-3 py-2.5 text-slate-600">{row.templateItems || <span className="text-slate-300">None</span>}</td>
      <td className="px-3 py-2.5 text-slate-600">{row.activeProjectRows || <span className="text-slate-300">—</span>}</td>
      <td className="px-3 py-2.5 text-right">
        {row.key !== "PM" && (
          <button
            type="button"
            disabled={pending}
            onClick={async () => {
              if (row.isActive && !(await confirmAction(`Retire "${row.name}"? It stops being offered on staffing plans and as an owner role. Projects that already have it keep it.`))) return;
              run(() => updateProjectRole(row.id, { isActive: !row.isActive }));
            }}
            className="text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            {row.isActive ? "Retire" : "Restore"}
          </button>
        )}
      </td>
    </tr>
  );
}
