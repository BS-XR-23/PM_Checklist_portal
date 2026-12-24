"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import { DEFAULT_OPEN_HOURS, MAX_OPEN_HOURS, type RetroFormat } from "@/lib/retro";
import { createRetro } from "./retro-actions";
import { errorText } from "@/lib/user-error";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";
const primary = "rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50";

export function CreateRetroForm({
  projectId,
  formats,
  sprints,
  defaultSprintId,
  defaultTitle,
}: {
  projectId: string;
  formats: RetroFormat[];
  sprints: { id: string; name: string }[];
  defaultSprintId: string | null;
  defaultTitle: string;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(defaultTitle);
  const [formatKey, setFormatKey] = useState(formats[0].key);
  const [columns, setColumns] = useState(formats[0].columns.join(", "));
  const [sprintId, setSprintId] = useState(defaultSprintId ?? "");
  const [hours, setHours] = useState(DEFAULT_OPEN_HOURS);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const format = formats.find((f) => f.key === formatKey) ?? formats[0];

  const create = () =>
    startTransition(async () => {
      setError(null);
      try {
        const r = await createRetro(projectId, {
          title,
          format: formatKey,
          columns: columns.split(",").map((c) => c.trim()),
          sprintId: sprintId || null,
          openHours: hours,
        });
        router.push(`/projects/${projectId}/delivery/retros/${r.id}`);
      } catch (e) {
        setError(errorText(e));
      }
    });

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <h2 className="text-sm font-semibold text-slate-800">New retro</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className={labelClass}>Title</span>
          <input className={inputClass} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <span className={labelClass}>Sprint</span>
          <select className={inputClass} value={sprintId} onChange={(e) => setSprintId(e.target.value)}>
            <option value="">No sprint</option>
            {sprints.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={labelClass}>Format</span>
          <select
            className={inputClass}
            value={formatKey}
            onChange={(e) => {
              const f = formats.find((x) => x.key === e.target.value) ?? formats[0];
              setFormatKey(f.key);
              setColumns(f.columns.join(", "));
            }}
          >
            {formats.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-slate-500">{format.hint}</span>
        </label>
        <label>
          <span className={labelClass}>Columns (comma-separated, 2 to 5)</span>
          <input className={inputClass} value={columns} onChange={(e) => setColumns(e.target.value)} />
        </label>
        <label>
          <span className={labelClass}>Link stays open for (hours)</span>
          <input type="number" min={1} max={MAX_OPEN_HOURS} className={inputClass} value={hours} onChange={(e) => setHours(Number(e.target.value))} />
          <span className="mt-1 block text-xs text-slate-500">1 to {MAX_OPEN_HOURS} hours. You can close it early or reopen it later.</span>
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className={primary} disabled={pending || !title.trim()} onClick={create}>
          {pending ? "Creating…" : "Create retro and get the link"}
        </button>
        {error && <p className="text-sm text-risk-600">{error}</p>}
      </div>
    </section>
  );
}
