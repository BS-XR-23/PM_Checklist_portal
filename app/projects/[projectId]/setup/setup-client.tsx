"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { PROJECT_TYPES, PROJECT_TYPE_LABELS } from "@/lib/schedule";
import { fillScheduleAction, previewDetailsChange, saveProjectDetails, type DetailsInput } from "./setup-actions";
import { errorText } from "@/lib/user-error";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";
const card = "rounded-xl border border-slate-200 bg-white p-5 space-y-4";
const primary = "rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50";
const secondary = "rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

const signed = (n: number) => `${n > 0 ? "+" : ""}${n} day${Math.abs(n) === 1 ? "" : "s"}`;

export function SetupClient({
  projectId,
  details,
  owners,
  pmName,
  gaps,
  naCount,
}: {
  projectId: string;
  details: DetailsInput;
  owners: ItemOwner[];
  pmName: string | null;
  gaps: { undated: number; unowned: number };
  naCount: number;
}) {
  return (
    <div className="space-y-6">
      <DetailsCard projectId={projectId} initial={details} />
      <ItemOwnersCard projectId={projectId} owners={owners} pmName={pmName} />
      <ScheduleCard projectId={projectId} gaps={gaps} naCount={naCount} hasDates={!!details.startDate || !!details.endDate} />
    </div>
  );
}

function DetailsCard({ projectId, initial }: { projectId: string; initial: DetailsInput }) {
  const [values, setValues] = useState<DetailsInput>(initial);
  const [saved, setSaved] = useState<DetailsInput>(initial);
  const [preview, setPreview] = useState<{ count: number; startDelta: number; endDelta: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const dirty = JSON.stringify(values) !== JSON.stringify(saved);
  const datesChanged = values.startDate !== saved.startDate || values.endDate !== saved.endDate;
  const set = (patch: Partial<DetailsInput>) => {
    setValues((v) => ({ ...v, ...patch }));
    setPreview(null);
    setMessage(null);
  };

  const save = (moveItems: boolean) =>
    startTransition(async () => {
      setError(null);
      try {
        const r = await saveProjectDetails(projectId, values, moveItems);
        setSaved(values);
        setPreview(null);
        const parts = [
          r.moved ? `moved ${r.moved} item${r.moved === 1 ? "" : "s"}` : null,
          r.markedNa ? `marked ${r.markedNa} item${r.markedNa === 1 ? "" : "s"} N/A` : null,
          r.restored ? `restored ${r.restored} item${r.restored === 1 ? "" : "s"} from N/A` : null,
        ].filter(Boolean);
        setMessage(`Saved${parts.length ? `: ${parts.join(", ")}` : ""}.`);
      } catch (e) {
        setError(errorText(e));
      }
    });

  const onSave = () =>
    startTransition(async () => {
      setError(null);
      try {
        if (datesChanged && saved.startDate && saved.endDate) {
          const p = await previewDetailsChange(projectId, values.startDate, values.endDate);
          if (p.count > 0) {
            setPreview(p);
            return;
          }
        }
        save(false);
      } catch (e) {
        setError(errorText(e));
      }
    });

  return (
    <section className={card}>
      <div>
        <h2 className="text-base font-semibold text-slate-900">Dates and project type</h2>
        <p className="text-sm text-slate-500">Checklist due dates are worked out from these.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className={labelClass}>Start date</label>
          <input type="date" value={values.startDate ?? ""} onChange={(e) => set({ startDate: e.target.value || null })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>End date</label>
          <input type="date" value={values.endDate ?? ""} onChange={(e) => set({ endDate: e.target.value || null })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Project type</label>
          <select value={values.projectType ?? ""} onChange={(e) => set({ projectType: e.target.value || null })} className={inputClass}>
            <option value="">Not set</option>
            {PROJECT_TYPES.map((t) => (
              <option key={t} value={t}>
                {PROJECT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Practice area</label>
          <input value={values.practiceArea} onChange={(e) => set({ practiceArea: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label className={labelClass}>Technology</label>
          <input value={values.technology} onChange={(e) => set({ technology: e.target.value })} placeholder="e.g. Unity, Meta Quest 3" className={inputClass} />
        </div>
      </div>

      {preview ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
          <p className="text-sm text-amber-900">
            {preview.count} not-started item{preview.count === 1 ? "" : "s"} have planned dates.
            {preview.startDelta !== 0 && ` Items timed from the start move ${signed(preview.startDelta)}.`}
            {preview.endDelta !== 0 && ` Items timed from the end move ${signed(preview.endDelta)}.`} Move them too?
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => save(true)} className={primary}>
              Save and move {preview.count} item{preview.count === 1 ? "" : "s"}
            </button>
            <button type="button" disabled={pending} onClick={() => save(false)} className={secondary}>
              Save dates only
            </button>
            <button type="button" disabled={pending} onClick={() => setPreview(null)} className="px-2 text-sm text-slate-500 hover:text-slate-700">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <button type="button" disabled={pending || !dirty} onClick={onSave} className={primary}>
            {pending ? "Saving…" : "Save"}
          </button>
          {message && <p className="text-sm text-emerald-700">{message}</p>}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </section>
  );
}

export type ItemOwner = { roleKey: string; roleName: string; holderName: string | null; openItems: number };

/** Who owns this project's checklist items, by role — read-only; people are changed on the staffing plan. */
function ItemOwnersCard({ projectId, owners, pmName }: { projectId: string; owners: ItemOwner[]; pmName: string | null }) {
  return (
    <section className={card}>
      <div>
        <h2 className="text-base font-semibold text-slate-900">Who owns the checklist items</h2>
        <p className="text-sm text-slate-500">
          Each checklist item has an owner role. Its owner is whoever fills that role on the{" "}
          <a href={`/projects/${projectId}/resourcing`} className="font-medium text-blue-600 hover:underline">
            staffing plan
          </a>
          ; a role nobody fills hands its items to the Project Manager. Changing who fills a role moves their open items, except ones
          reassigned by hand.
        </p>
      </div>
      {owners.length === 0 ? (
        <p className="text-sm text-slate-400">No checklist item on this project names an owner role.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {owners.map((o) => (
            <li key={o.roleKey} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2 text-sm">
              <span className="font-medium text-slate-800">{o.roleName}</span>
              <span className="text-slate-600">
                {o.holderName ?? (
                  <span className="text-amber-700">Not filled: items go to {pmName ?? "the Project Manager (also not filled)"}</span>
                )}
                <span className="ml-2 text-xs text-slate-400">{o.openItems} open</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <a href={`/projects/${projectId}/resourcing`} className={secondary + " inline-block"}>
        Open the staffing plan
      </a>
    </section>
  );
}

function ScheduleCard({ projectId, gaps, naCount, hasDates }: { projectId: string; gaps: { undated: number; unowned: number }; naCount: number; hasDates: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const nothing = gaps.undated === 0 && gaps.unowned === 0;

  return (
    <section className={card}>
      <div>
        <h2 className="text-base font-semibold text-slate-900">Fill empty dates and owners</h2>
        <p className="text-sm text-slate-500">For not-started items only. Dates and owners someone already set are never changed.</p>
      </div>
      <ul className="space-y-1 text-sm text-slate-700">
        <li>
          <strong>{gaps.undated}</strong> item{gaps.undated === 1 ? "" : "s"} can get a planned date
          {!hasDates && gaps.undated === 0 ? " (set the start and end dates first)" : ""}
        </li>
        <li>
          <strong>{gaps.unowned}</strong> item{gaps.unowned === 1 ? "" : "s"} can get an owner{gaps.unowned === 0 ? " (pick key people above if any role is empty)" : ""}
        </li>
        <li className="text-slate-500">
          {naCount} item{naCount === 1 ? " is" : "s are"} N/A
        </li>
      </ul>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={pending || nothing}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              try {
                const r = await fillScheduleAction(projectId);
                setMessage(`Dated ${r.dated} item${r.dated === 1 ? "" : "s"} and assigned ${r.assigned}.`);
              } catch (e) {
                setError(errorText(e));
              }
            })
          }
          className={primary}
        >
          {pending ? "Filling…" : "Fill empty dates and owners"}
        </button>
        {message && <p className="text-sm text-emerald-700">{message}</p>}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </section>
  );
}
