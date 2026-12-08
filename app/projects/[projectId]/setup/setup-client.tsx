"use client";

import { useState, useTransition } from "react";
import { OWNER_ROLES, OWNER_ROLE_LABELS, PROJECT_TYPES, PROJECT_TYPE_LABELS } from "@/lib/schedule";
import { copyFromProjectAction, fillScheduleAction, previewDetailsChange, saveProjectDetails, setKeyPersonAction, type DetailsInput } from "./setup-actions";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";
const card = "rounded-xl border border-slate-200 bg-white p-5 space-y-4";
const primary = "rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50";
const secondary = "rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

type Person = { id: string; name: string; title: string | null };
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const signed = (n: number) => `${n > 0 ? "+" : ""}${n} day${Math.abs(n) === 1 ? "" : "s"}`;

export function SetupClient({
  projectId,
  details,
  people,
  keyPeople,
  gaps,
  naCount,
  sources,
  copyParts,
}: {
  projectId: string;
  details: DetailsInput;
  people: Person[];
  keyPeople: Record<string, string | null>;
  gaps: { undated: number; unowned: number };
  naCount: number;
  sources: { id: string; name: string; client: string | null }[];
  copyParts: { key: string; label: string }[];
}) {
  return (
    <div className="space-y-6">
      <DetailsCard projectId={projectId} initial={details} />
      <KeyPeopleCard projectId={projectId} people={people} initial={keyPeople} />
      <ScheduleCard projectId={projectId} gaps={gaps} naCount={naCount} hasDates={!!details.startDate || !!details.endDate} />
      <CopyCard projectId={projectId} sources={sources} parts={copyParts} />
    </div>
  );
}

function DetailsCard({ projectId, initial }: { projectId: string; initial: DetailsInput }) {
  const [values, setValues] = useState<DetailsInput>(initial);
  const [saved, setSaved] = useState<DetailsInput>(initial);
  const [preview, setPreview] = useState<{ count: number; startDelta: number; endDelta: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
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
        setError(errText(e));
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
        setError(errText(e));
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

function KeyPeopleCard({ projectId, people, initial }: { projectId: string; people: Person[]; initial: Record<string, string | null> }) {
  const [values, setValues] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const change = (role: string, personId: string | null) => {
    const previous = values[role];
    setValues((v) => ({ ...v, [role]: personId }));
    startTransition(async () => {
      setError(null);
      try {
        const r = await setKeyPersonAction(projectId, role, personId);
        const name = people.find((p) => p.id === personId)?.name;
        setMessage(
          personId
            ? `${name} is now the ${OWNER_ROLE_LABELS[role as keyof typeof OWNER_ROLE_LABELS]}${r.addedToTeam ? " and was added to the team" : ""}; ${r.reassigned} open item${r.reassigned === 1 ? "" : "s"} assigned to them.`
            : `${OWNER_ROLE_LABELS[role as keyof typeof OWNER_ROLE_LABELS]} cleared. Their items keep their current owner.`
        );
      } catch (e) {
        setValues((v) => ({ ...v, [role]: previous }));
        setError(errText(e));
      }
    });
  };

  return (
    <section className={card}>
      <div>
        <h2 className="text-base font-semibold text-slate-900">Key people</h2>
        <p className="text-sm text-slate-500">
          Each checklist item has a default owner role. Picking someone here adds them to the team and gives them that role&apos;s open items that are
          unassigned or still with the previous person. Items you reassigned by hand keep their owner.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {OWNER_ROLES.map((role) => (
          <div key={role}>
            <label className={labelClass}>{OWNER_ROLE_LABELS[role]}</label>
            <select value={values[role] ?? ""} disabled={pending} onChange={(e) => change(role, e.target.value || null)} className={inputClass}>
              <option value="">Not set</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.title ? ` — ${p.title}` : ""}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      {people.length === 0 && <p className="text-xs text-slate-400">No people yet — a Super Admin adds them in Admin → People.</p>}
      {message && <p className="text-sm text-emerald-700">{message}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </section>
  );
}

function ScheduleCard({ projectId, gaps, naCount, hasDates }: { projectId: string; gaps: { undated: number; unowned: number }; naCount: number; hasDates: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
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
                setError(errText(e));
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

function CopyCard({ projectId, sources, parts }: { projectId: string; sources: { id: string; name: string; client: string | null }[]; parts: { key: string; label: string }[] }) {
  const [sourceId, setSourceId] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <section className={card}>
      <div>
        <h2 className="text-base font-semibold text-slate-900">Start from a past project</h2>
        <p className="text-sm text-slate-500">
          Copies into this project only where it&apos;s still empty, without dates, progress, owners, invoices or sign-offs.
        </p>
      </div>
      <div>
        <label className={labelClass}>Copy from</label>
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className={inputClass}>
          <option value="">Choose a project</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.client ? ` — ${s.client}` : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        {parts.map((p) => (
          <label key={p.key} className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={chosen.includes(p.key)}
              onChange={(e) => setChosen((c) => (e.target.checked ? [...c, p.key] : c.filter((x) => x !== p.key)))}
              className="mt-0.5"
            />
            {p.label}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={pending || !sourceId || chosen.length === 0}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              try {
                const results = await copyFromProjectAction(projectId, sourceId, chosen);
                setMessage(results.map((r) => (r.skipped ? `${r.part}: skipped, ${r.skipped}` : `${r.part}: ${r.copied} copied`)).join(" · "));
              } catch (e) {
                setError(errText(e));
              }
            })
          }
          className={primary}
        >
          {pending ? "Copying…" : "Copy"}
        </button>
        {message && <p className="text-sm text-slate-700">{message}</p>}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </section>
  );
}
