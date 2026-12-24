"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import clsx from "clsx";
import { InlineSelect, InlineDate } from "@/components/ui/inline-edit";
import { avatarColorFromString } from "@/lib/colors";
import { formatDate, initials } from "@/lib/format";
import { addRolesForTypeAction, addStaffingRow, removeStaffingRow, updateStaffingRow, type StaffingResult } from "./resourcing-actions";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

export type StaffingRow = {
  id: string;
  roleId: string | null;
  roleKey: string | null;
  roleName: string;
  roleOrder: number;
  /** False for an old roster row whose free-text role isn't on the role list yet. */
  inRoleList: boolean;
  personId: string | null;
  personName: string | null;
  personTitle: string | null;
  startDate: string | null; // yyyy-mm-dd
  endDate: string | null;
  status: "gap" | "current" | "upcoming" | "ended";
};

type Role = { id: string; key: string; name: string };
type Person = { id: string; name: string; title: string | null };

const field = "w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
/** "3 open checklist items moved to the role's owner. Gave Ana portal access." — or null when nothing else changed. */
const changeText = (r: StaffingResult) => {
  const parts = [
    r.moved ? `${r.moved} open checklist item${r.moved === 1 ? "" : "s"} moved to the role's owner.` : null,
    r.access.given.length ? `Gave ${r.access.given.join(", ")} portal access to this project.` : null,
    r.access.ended.length ? `Ended portal access for ${r.access.ended.join(", ")}.` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function StaffingPlan({
  projectId,
  rows,
  roles,
  people,
  canEdit,
  openItemsByRole,
  pmName,
  typeLabel,
  missingTypeRoles,
}: {
  projectId: string;
  rows: StaffingRow[];
  roles: Role[];
  people: Person[];
  canEdit: boolean;
  openItemsByRole: Record<string, number>;
  pmName: string | null;
  typeLabel: string | null;
  missingTypeRoles: string[];
}) {
  const [showEnded, setShowEnded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // A role is filled when someone is on it now or about to start (same rule as lib/staffing-core.ts unfilledRoles).
  const filledKeys = new Set(rows.filter((r) => (r.status === "current" || r.status === "upcoming") && r.roleKey).map((r) => r.roleKey));
  const unfilled = Array.from(new Set(rows.filter((r) => r.roleKey && !filledKeys.has(r.roleKey)).map((r) => r.roleName)));

  const live = rows.filter((r) => r.status !== "ended").sort((a, b) => a.roleOrder - b.roleOrder || a.roleName.localeCompare(b.roleName));
  const ended = rows.filter((r) => r.status === "ended");

  return (
    <div className="space-y-4">
      {unfilled.length > 0 && (
        <div className="rounded-lg border border-warn-200 bg-warn-50 px-4 py-3 text-sm text-warn-900">
          <span className="font-semibold">
            {plural(unfilled.length, "role")} not filled: {unfilled.join(", ")}.
          </span>{" "}
          Their checklist items go to the Project Manager{pmName ? ` (${pmName})` : ""} until someone fills them.
          {!pmName && " Nobody fills Project Manager either, so those items have no owner."}
        </div>
      )}

      {canEdit && missingTypeRoles.length > 0 && <AddTypeRoles projectId={projectId} typeLabel={typeLabel} names={missingTypeRoles} onDone={setNotice} />}

      {canEdit && <AddRowForm projectId={projectId} roles={roles} people={people} onDone={setNotice} />}
      {notice && <p className="text-sm text-good-700">{notice}</p>}

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-white bg-white/85 px-4 py-8 text-center text-sm text-slate-500 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur">
          No roles on this plan yet.{canEdit ? " Add the first one above." : ""}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white">
          <ul className="divide-y divide-slate-100">
            {live.map((r) => (
              <Row key={r.id} projectId={projectId} row={r} roles={roles} people={people} canEdit={canEdit} openItems={r.roleKey ? openItemsByRole[r.roleKey] ?? 0 : 0} onDone={setNotice} />
            ))}
          </ul>
          {ended.length > 0 && (
            <div className="border-t border-slate-100">
              <button type="button" onClick={() => setShowEnded((v) => !v)} className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-500 hover:text-slate-800">
                {showEnded ? "▾" : "▸"} {ended.length} no longer on the project
              </button>
              {showEnded && (
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {ended.map((r) => (
                    <Row key={r.id} projectId={projectId} row={r} roles={roles} people={people} canEdit={canEdit} openItems={0} onDone={setNotice} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AddTypeRoles({ projectId, typeLabel, names, onDone }: { projectId: string; typeLabel: string | null; names: string[]; onDone: (m: string | null) => void }) {
  const [pending, startTransition] = useActionTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
      <p className="flex-1 text-slate-600">
        A {typeLabel} project usually needs {names.join(", ")}, which {names.length === 1 ? "isn't" : "aren't"} on this plan.
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            try {
              const r = await addRolesForTypeAction(projectId);
              onDone(r.added.length ? `Added ${r.added.join(", ")} as roles to fill.` : null);
            } catch (e) {
              setError(errorText(e));
            }
          })
        }
        className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 bg-white"
      >
        {pending ? "Adding…" : `Add ${names.length === 1 ? "it" : `these ${names.length}`}`}
      </button>
      {error && <p className="w-full text-xs text-risk-600">{error}</p>}
    </div>
  );
}

function AddRowForm({ projectId, roles, people, onDone }: { projectId: string; roles: Role[]; people: Person[]; onDone: (m: string | null) => void }) {
  const [roleId, setRoleId] = useState("");
  const [personId, setPersonId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!roleId) return;
        setError(null);
        startTransition(async () => {
          try {
            const r = await addStaffingRow(projectId, { roleId, personId: personId || null, startDate: startDate || null, endDate: endDate || null });
            setRoleId("");
            setPersonId("");
            setStartDate("");
            setEndDate("");
            onDone(changeText(r));
          } catch (err) {
            setError(errorText(err));
          }
        });
      }}
      className="rounded-xl border border-slate-200 bg-white p-4"
    >
      <p className="mb-2 text-sm font-semibold text-slate-900">Add a role</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.4fr_1fr_1fr_auto] lg:items-end">
        <label className="block">
          <span className="mb-1 block text-xs text-slate-500">Role</span>
          <select required value={roleId} disabled={pending} onChange={(e) => setRoleId(e.target.value)} className={field}>
            <option value="" disabled>
              Select role
            </option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-slate-500">Filled by</span>
          <select value={personId} disabled={pending} onChange={(e) => setPersonId(e.target.value)} className={field}>
            <option value="">Nobody yet (a role to fill)</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.title ? ` — ${p.title}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-slate-500">From (optional)</span>
          <input type="date" value={startDate} disabled={pending} onChange={(e) => setStartDate(e.target.value)} className={field} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-slate-500">Until (optional)</span>
          <input type="date" value={endDate} disabled={pending} onChange={(e) => setEndDate(e.target.value)} className={field} />
        </label>
        <button type="submit" disabled={pending || !roleId} className="rounded-xl bg-brand-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        People only (everyone designated to work on projects). Not in the list? A Super Admin adds them in{" "}
        <a href="/admin/people" className="font-medium text-brand-600 hover:underline">
          People
        </a>
        . Roles come from{" "}
        <a href="/settings/project-roles" className="font-medium text-brand-600 hover:underline">
          Project roles
        </a>
        .
      </p>
      {error && <p className="mt-2 text-xs text-risk-600">{error}</p>}
    </form>
  );
}

function dateRange(row: StaffingRow): string {
  const f = (d: string) => formatDate(d + "T00:00:00");
  if (!row.startDate && !row.endDate) return row.status === "gap" ? "" : "No dates set";
  if (row.status === "upcoming" && row.startDate) return `Starts ${f(row.startDate)}${row.endDate ? ` · until ${f(row.endDate)}` : ""}`;
  if (row.status === "ended" && row.endDate) return `Ended ${f(row.endDate)}`;
  const from = row.startDate ? `From ${f(row.startDate)}` : "";
  const to = row.endDate ? `until ${f(row.endDate)}` : "ongoing";
  return from ? `${from} · ${to}` : to.charAt(0).toUpperCase() + to.slice(1);
}

function Row({
  projectId,
  row,
  roles,
  people,
  canEdit,
  openItems,
  onDone,
}: {
  projectId: string;
  row: StaffingRow;
  roles: Role[];
  people: Person[];
  canEdit: boolean;
  openItems: number;
  onDone: (m: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useActionTransition();
  const [error, setError] = useState<string | null>(null);
  const save = async (input: Parameters<typeof updateStaffingRow>[2]) => {
    const r = await updateStaffingRow(row.id, projectId, input);
    onDone(changeText(r));
  };
  // A retired role or an old free-text role still has to show as the current value.
  const roleIds = row.roleId && !roles.some((r) => r.id === row.roleId) ? [row.roleId, ...roles.map((r) => r.id)] : ["", ...roles.map((r) => r.id)];
  const gap = row.status === "gap";

  return (
    <li className={clsx("px-4 py-3", pending && "opacity-60", row.status === "ended" && !editing && "opacity-70")}>
      <div className="flex items-start gap-3">
        {row.personName ? (
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
            style={{ backgroundColor: avatarColorFromString(row.personName) }}
          >
            {initials(row.personName)}
          </span>
        ) : (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-warn-300 text-xs font-semibold text-warn-500">?</span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <p className="text-sm font-semibold text-slate-800">{row.roleName}</p>
            {!row.inRoleList && <span className="text-[11px] text-slate-400">(not on the role list; pick a role)</span>}
            {gap ? (
              <span className="rounded-full bg-warn-50 px-2 py-0.5 text-[11px] font-semibold text-warn-700">Not filled</span>
            ) : (
              <p className="text-sm text-slate-600">
                {row.personName}
                {row.personTitle ? <span className="text-slate-400"> · {row.personTitle}</span> : null}
              </p>
            )}
            {openItems > 0 && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600" title="Open checklist items this role owns on this project">
                {plural(openItems, "open checklist item")}
              </span>
            )}
          </div>
          {dateRange(row) && <p className="text-xs text-slate-500">{dateRange(row)}</p>}
        </div>
        {canEdit && (
          <button type="button" onClick={() => setEditing((v) => !v)} className="shrink-0 text-xs font-medium text-brand-600 hover:text-brand-700">
            {editing ? "Done" : gap ? "Fill" : "Edit"}
          </button>
        )}
      </div>

      {editing && (
        <div className="mt-2.5 ml-12 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-0.5 block text-[11px] text-slate-500">Filled by</span>
            <InlineSelect
              value={row.personId ?? ""}
              options={["", ...people.map((p) => p.id)]}
              renderOption={(id) => (id === "" ? "Nobody (a role to fill)" : people.find((p) => p.id === id)?.name ?? row.personName ?? id)}
              onSave={(v) => save({ personId: v || null })}
            />
          </label>
          <label className="block">
            <span className="mb-0.5 block text-[11px] text-slate-500">Role</span>
            <InlineSelect
              value={row.roleId ?? ""}
              options={roleIds}
              renderOption={(id) => (id === "" ? `${row.roleName} (pick a role)` : roles.find((r) => r.id === id)?.name ?? row.roleName)}
              onSave={async (v) => {
                if (v) await save({ roleId: v });
              }}
            />
          </label>
          <label className="block">
            <span className="mb-0.5 block text-[11px] text-slate-500">From</span>
            <InlineDate value={row.startDate} onSave={(v) => save({ startDate: v })} />
          </label>
          <label className="block">
            <span className="mb-0.5 block text-[11px] text-slate-500">Until (empty if ongoing)</span>
            <InlineDate value={row.endDate} onSave={(v) => save({ endDate: v })} />
          </label>
          <div className="sm:col-span-2 lg:col-span-4">
            <button
              type="button"
              disabled={pending}
              onClick={async () => {
                const who = row.personName ? `${row.personName} as ${row.roleName}` : `the ${row.roleName} role`;
                if (!(await confirmAction(`Remove ${who} from this staffing plan? Their open checklist items for this role go to the role's next owner (or the Project Manager). To keep a record, set an end date instead.`))) return;
                setError(null);
                startTransition(async () => {
                  try {
                    const r = await removeStaffingRow(row.id, projectId);
                    onDone(changeText(r));
                  } catch (e) {
                    setError(errorText(e));
                  }
                });
              }}
              className="text-xs font-medium text-risk-600 hover:text-risk-700"
            >
              Remove from the plan
            </button>
            {error && <p className="mt-1 text-xs text-risk-600">{error}</p>}
          </div>
        </div>
      )}
    </li>
  );
}
