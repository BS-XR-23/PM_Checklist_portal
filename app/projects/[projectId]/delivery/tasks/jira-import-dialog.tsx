"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ImportPlan } from "@/lib/jira-import";
import { newSprintProblem, type NewSprint } from "@/lib/jira-new-sprint";
import { applyJiraImport, previewJiraImport } from "./jira-actions";

const FIELD_LABEL: Record<string, string> = { title: "Title", storyPoints: "Story points", pctComplete: "% complete", actualHours: "Actual hours", sprint: "Sprint", assignee: "Assignee" };
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Upload a Jira CSV export, see every change, then apply. */
export function JiraImportButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [createNew, setCreateNew] = useState(true);
  const [titles, setTitles] = useState(true);
  const [newSprints, setNewSprints] = useState<NewSprint[]>([]); // the missing sprints that are ticked
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const fd = () => {
    const f = new FormData();
    if (file) f.set("file", file);
    return f;
  };
  const reset = () => {
    setFile(null);
    setPlan(null);
    setNewSprints([]);
    setResult(null);
    setError(null);
  };
  const preview = (f: File, withTitles: boolean, sprints: NewSprint[]) => {
    setError(null);
    const data = new FormData();
    data.set("file", f);
    startTransition(async () => {
      try {
        setPlan(await previewJiraImport(projectId, data, { titles: withTitles, withSprints: sprints.map((s) => s.name) }));
      } catch (e) {
        setPlan(null);
        setError(errText(e));
      }
    });
  };
  const choose = (f: File) => {
    reset();
    setFile(f);
    preview(f, titles, []);
  };
  const toggleTitles = (on: boolean) => {
    setTitles(on);
    if (file) preview(file, on, newSprints);
  };
  const toggleSprint = (name: string, on: boolean) => {
    const next = on ? [...newSprints, { name, startDate: "", endDate: "" }] : newSprints.filter((s) => s.name !== name);
    setNewSprints(next);
    if (file) preview(file, titles, next);
  };
  const setSprintDate = (name: string, dates: Partial<NewSprint>) => setNewSprints((all) => all.map((s) => (s.name === name ? { ...s, ...dates } : s)));
  const sprintProblem = newSprints.map(newSprintProblem).find((p) => p) ?? null;
  const apply = () =>
    startTransition(async () => {
      setError(null);
      try {
        const r = await applyJiraImport(projectId, fd(), { createNew, titles, newSprints });
        setResult(`Updated ${r.updated} task${r.updated === 1 ? "" : "s"}${r.created ? `, added ${r.created}` : ""}${r.sprints ? `, created ${r.sprints} draft sprint${r.sprints === 1 ? "" : "s"}` : ""}.${r.failed.length ? ` ${r.failed.length} couldn't be updated: ${r.failed.join("; ")}` : ""}`);
        setPlan(null);
        setNewSprints([]);
        router.refresh();
      } catch (e) {
        setError(errText(e));
      }
    });

  const changed = plan?.updates.filter((u) => u.changes.length > 0) ?? [];
  const blocked = plan?.updates.filter((u) => u.notes.length > 0) ?? [];

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
        Import from Jira
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-4" onClick={() => !pending && setOpen(false)}>
          <div className="my-8 w-full max-w-4xl space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Import from Jira">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Import progress from Jira</h3>
              <p className="mt-1 text-sm text-slate-600">
                In Jira, filter the project&apos;s issues and choose Export → CSV. Issues match tasks by Jira key = WBS#. Status sets % complete (Done 100%, To Do 0%, in progress keeps your
                figure or 50%), Time Spent sets actual hours, the latest sprint moves the task into the portal sprint with the same name. Hours you entered stay where Jira has none. Nothing is saved until you apply.
              </p>
            </div>
            <input type="file" accept=".csv,.xlsx" disabled={pending} onChange={(e) => e.target.files?.[0] && choose(e.target.files[0])} className="block text-sm" />
            {pending && !plan && <p className="text-sm text-slate-500">Reading the file…</p>}
            {error && <p className="text-sm text-rose-600">{error}</p>}
            {result && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result}</p>}

            {plan && (
              <div className="space-y-3">
                <p className="text-sm text-slate-700">
                  <strong>{changed.length}</strong> task{changed.length === 1 ? "" : "s"} will change · {plan.unchanged} already match · {plan.newIssues.length} Jira issue
                  {plan.newIssues.length === 1 ? "" : "s"} have no task yet
                </p>
                {plan.warnings.map((w) => (
                  <p key={w} className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    {w}
                  </p>
                ))}
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={titles} disabled={pending} onChange={(e) => toggleTitles(e.target.checked)} className="mt-1" />
                  <span>Update task titles to match Jira. Untick this if you reword titles in the portal.</span>
                </label>
                {plan.missingSprints.length > 0 && (
                  <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
                    <legend className="px-1 text-sm font-medium text-slate-800">Sprints not in the portal</legend>
                    <p className="text-xs text-slate-600">
                      Tick a sprint to add it as a draft and move its tasks there. If it was only renamed in Jira, give the portal sprint the same name instead (Delivery → Sprints), then import again.
                    </p>
                    {plan.missingSprints.map((m) => {
                      const chosen = newSprints.find((s) => s.name === m.name);
                      return (
                        <div key={m.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-700">
                          <label className="flex items-center gap-2">
                            <input type="checkbox" checked={!!chosen} disabled={pending} onChange={(e) => toggleSprint(m.name, e.target.checked)} />
                            <span>
                              Create <strong>{m.name}</strong> ({m.tasks} task{m.tasks === 1 ? "" : "s"})
                            </span>
                          </label>
                          {chosen && (
                            <>
                              <label className="flex items-center gap-1 text-xs text-slate-600">
                                Start
                                <input type="date" value={chosen.startDate} onChange={(e) => setSprintDate(m.name, { startDate: e.target.value })} className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
                              </label>
                              <label className="flex items-center gap-1 text-xs text-slate-600">
                                End
                                <input type="date" min={chosen.startDate || undefined} value={chosen.endDate} onChange={(e) => setSprintDate(m.name, { endDate: e.target.value })} className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
                              </label>
                            </>
                          )}
                        </div>
                      );
                    })}
                    {sprintProblem && <p className="text-xs text-amber-700">{sprintProblem}</p>}
                  </fieldset>
                )}
                {changed.length > 0 && (
                  <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">Task</th>
                          <th className="px-3 py-2 font-medium">Field</th>
                          <th className="px-3 py-2 font-medium">Now</th>
                          <th className="px-3 py-2 font-medium">After import</th>
                        </tr>
                      </thead>
                      <tbody>
                        {changed.flatMap((u) =>
                          u.changes.map((c, i) => (
                            <tr key={`${u.taskId}-${c.field}`} className="border-t border-slate-100">
                              <td className="px-3 py-1.5 text-slate-800">{i === 0 ? <><span className="font-mono text-xs text-slate-500">{u.key}</span> {u.title}</> : null}</td>
                              <td className="px-3 py-1.5 text-slate-600">{FIELD_LABEL[c.field]}</td>
                              <td className="px-3 py-1.5 text-slate-500">{c.from}</td>
                              <td className="px-3 py-1.5 font-medium text-slate-900">{c.to}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
                {blocked.length > 0 && (
                  <details className="text-xs text-slate-600">
                    <summary className="cursor-pointer">{blocked.length} task(s) partly or not updated — why</summary>
                    <ul className="mt-1 list-disc pl-5">
                      {blocked.map((u) => (
                        <li key={u.taskId}>
                          {u.key} {u.title}: {u.notes.join("; ")}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {plan.newIssues.length > 0 && (
                  <label className="flex items-start gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={createNew} onChange={(e) => setCreateNew(e.target.checked)} className="mt-1" />
                    <span>
                      Add the {plan.newIssues.length} new issue{plan.newIssues.length === 1 ? "" : "s"} as tasks ({plan.newIssues.slice(0, 5).map((i) => i.key).join(", ")}
                      {plan.newIssues.length > 5 ? ", …" : ""}). Run the import again afterwards to bring in their progress.
                    </span>
                  </label>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                disabled={pending}
                onClick={() => {
                  reset();
                  setOpen(false);
                }}
              >
                Close
              </button>
              {plan && (changed.length > 0 || newSprints.length > 0 || (createNew && plan.newIssues.length > 0)) && (
                <button type="button" className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50" disabled={pending || !!sprintProblem} onClick={apply}>
                  {pending ? "Working…" : "Apply import"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
