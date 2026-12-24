"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import { newSprintProblem, type NewSprint } from "@/lib/jira-new-sprint";
import { applyJiraImport, previewJiraImport, type JiraPreview } from "./jira-actions";
import { errorText } from "@/lib/user-error";
import { DIALOG_BACKDROP } from "@/components/ui/dashboard";

const FIELD_LABEL: Record<string, string> = { title: "Title", storyPoints: "Story points", pctComplete: "% complete", actualHours: "Actual hours", sprint: "Sprint", assignee: "Assignee" };
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Everything ticked on the screen. Any change except dates and roles previews again. */
type Ticked = {
  titles: boolean;
  createNew: boolean;
  epics: boolean;
  /** Left out until the person changes one: the project's saved choice applies. */
  doneStatuses?: string[];
  sprints: NewSprint[];
  people: { personId: string; roleId: string }[];
};
const START: Ticked = { titles: true, createNew: true, epics: false, sprints: [], people: [] };

/** Upload a Jira CSV export, see every change, then apply. */
export function JiraImportButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<JiraPreview | null>(null);
  const [ticked, setTicked] = useState<Ticked>(START);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const plan = preview?.plan ?? null;

  const formData = (f: File) => {
    const data = new FormData();
    data.set("file", f);
    return data;
  };
  const reset = () => {
    setFile(null);
    setPreview(null);
    setTicked(START);
    setResult(null);
    setError(null);
  };
  const runPreview = (f: File, t: Ticked) => {
    setError(null);
    const { sprints, people, ...choices } = t;
    startTransition(async () => {
      try {
        setPreview(await previewJiraImport(projectId, formData(f), { ...choices, withSprints: sprints.map((s) => s.name), withPeople: people.map((p) => p.personId) }));
      } catch (e) {
        setPreview(null);
        setError(errorText(e));
      }
    });
  };
  const choose = (f: File) => {
    reset();
    setFile(f);
    runPreview(f, START);
  };
  const change = (patch: Partial<Ticked>) => {
    const next = { ...ticked, ...patch };
    setTicked(next);
    if (file) runPreview(file, next);
  };
  const toggleSprint = (name: string, on: boolean) => change({ sprints: on ? [...ticked.sprints, { name, startDate: "", endDate: "" }] : ticked.sprints.filter((s) => s.name !== name) });
  const setSprintDate = (name: string, dates: Partial<NewSprint>) => setTicked((t) => ({ ...t, sprints: t.sprints.map((s) => (s.name === name ? { ...s, ...dates } : s)) }));
  const togglePerson = (personId: string, on: boolean) => change({ people: on ? [...ticked.people, { personId, roleId: "" }] : ticked.people.filter((p) => p.personId !== personId) });
  const setRole = (personId: string, roleId: string) => setTicked((t) => ({ ...t, people: t.people.map((p) => (p.personId === personId ? { ...p, roleId } : p)) }));
  const setComplete = (name: string, complete: boolean) => {
    const others = (preview?.doneStatuses ?? []).filter((s) => s.toLowerCase() !== name.toLowerCase());
    change({ doneStatuses: complete ? [...others, name] : others });
  };

  const sprintProblem = ticked.sprints.map(newSprintProblem).find((p) => p) ?? null;
  const roleProblem = ticked.people.some((p) => !p.roleId) ? "Pick a role for each person you add." : null;
  const apply = () => {
    if (!file) return;
    startTransition(async () => {
      setError(null);
      try {
        const { sprints, people, ...choices } = ticked;
        const r = await applyJiraImport(projectId, formData(file), { ...choices, newSprints: sprints, newPeople: people });
        const done = [
          r.created ? `added ${count(r.created, "task")}` : null,
          r.updated ? `updated ${count(r.updated, "task")}` : null,
          r.sprints ? `created ${count(r.sprints, "draft sprint")}` : null,
          r.people ? `added ${count(r.people, "person", "people")} to the team` : null,
        ].filter(Boolean);
        const text = done.length ? done.join(", ") : "saved your choices";
        setResult(`${text[0].toUpperCase()}${text.slice(1)}.${r.failed.length ? ` ${r.failed.length} couldn't be updated: ${r.failed.join("; ")}` : ""}`);
        setPreview(null);
        setFile(null);
        setTicked(START);
        router.refresh();
      } catch (e) {
        setError(errorText(e));
      }
    });
  };

  const changed = plan?.updates.filter((u) => u.changes.length > 0) ?? [];
  const adding = plan?.newIssues.filter((i) => i.add) ?? [];
  const newWork = plan?.newIssues.filter((i) => !i.epic) ?? [];
  const newEpics = plan?.newIssues.filter((i) => i.epic) ?? [];
  const blocked = [
    ...(plan?.updates ?? []).map((u) => ({ key: u.key, title: u.title, notes: u.notes })),
    ...adding.map((i) => ({ key: i.key, title: i.summary, notes: i.notes })),
  ].filter((t) => t.notes.length > 0);
  const valueOf = (i: (typeof adding)[number], field: string) => i.changes.find((c) => c.field === field)?.to ?? "—";
  const canApply = !!plan && (changed.length > 0 || adding.length > 0 || ticked.sprints.length > 0 || ticked.people.length > 0 || !!ticked.doneStatuses);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
        Import from Jira
      </button>
      {open && (
        <div className={DIALOG_BACKDROP} onClick={() => !pending && setOpen(false)}>
          <div className="m-auto w-full max-w-4xl space-y-4 rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Import from Jira">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Import from Jira</h3>
              <p className="mt-1 text-sm text-slate-600">
                In Jira, filter the project&apos;s issues and choose Export → CSV (all fields). Issues match tasks by Jira key = WBS#. Story points, sprint, assignee, status and time spent come
                in together, for new and existing tasks. Status sets % complete: Done 100%, To Do 0%, in progress keeps your figure or 50%. Where Jira has no points, hours or assignee, yours stay.
                Nothing is saved until you apply.
              </p>
            </div>
            <input type="file" accept=".csv,.xlsx" disabled={pending} onClick={(e) => (e.currentTarget.value = "") /* so the same file can be chosen again */} onChange={(e) => e.target.files?.[0] && choose(e.target.files[0])} className="block text-sm" />
            {pending && !plan && <p className="text-sm text-slate-500">Reading the file…</p>}
            {error && <p className="text-sm text-risk-600">{error}</p>}
            {result && <p className="rounded-md bg-good-50 px-3 py-2 text-sm text-good-800">{result}</p>}

            {plan && (
              <div className="space-y-3">
                <p className="text-sm text-slate-700">
                  <strong>{adding.length}</strong> new task{adding.length === 1 ? "" : "s"} · <strong>{changed.length}</strong> will change · {plan.unchanged} already match
                </p>
                {plan.warnings.map((w) => (
                  <p key={w} className="rounded-md bg-warn-50 px-3 py-2 text-xs text-warn-800">
                    {w}
                  </p>
                ))}
                {newWork.length > 0 && (
                  <label className="flex items-start gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={ticked.createNew} disabled={pending} onChange={(e) => change({ createNew: e.target.checked })} className="mt-1" />
                    <span>Add the {count(newWork.length, "issue")} with no task yet as new tasks.</span>
                  </label>
                )}
                {newEpics.length > 0 && (
                  <label className="flex items-start gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={ticked.epics && ticked.createNew} disabled={pending || !ticked.createNew} onChange={(e) => change({ epics: e.target.checked })} className="mt-1" />
                    <span>Add the {count(newEpics.length, "epic")} as tasks too. Epics group other issues, so they usually have no points and only raise the task count.</span>
                  </label>
                )}
                <label className="flex items-start gap-2 text-sm text-slate-700">
                  <input type="checkbox" checked={ticked.titles} disabled={pending} onChange={(e) => change({ titles: e.target.checked })} className="mt-1" />
                  <span>Update task titles to match Jira. Untick this if you reword titles in the portal.</span>
                </label>
                {plan.missingSprints.length > 0 && (
                  <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
                    <legend className="px-1 text-sm font-medium text-slate-800">Sprints not in the portal</legend>
                    <p className="text-xs text-slate-600">
                      Tick a sprint to add it as a draft and move its tasks there. If it was only renamed in Jira, give the portal sprint the same name instead (Delivery → Sprints), then import again.
                    </p>
                    {plan.missingSprints.map((m) => {
                      const chosen = ticked.sprints.find((s) => s.name === m.name);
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
                    {sprintProblem && <p className="text-xs text-warn-700">{sprintProblem}</p>}
                  </fieldset>
                )}
                {preview!.people.length > 0 && (
                  <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
                    <legend className="px-1 text-sm font-medium text-slate-800">People not on this project&apos;s team</legend>
                    <p className="text-xs text-slate-600">
                      {preview!.canManage
                        ? "Tick someone to add them to the team and assign their tasks. If they have a portal account, joining the team also gives them access to this project. Anyone you leave out keeps their tasks as they are now."
                        : "Their tasks keep the current assignee. The project's PM or a Super Admin can add them to the team."}
                    </p>
                    {preview!.people.map((m) => {
                      const person = m.person;
                      const chosen = person ? ticked.people.find((p) => p.personId === person.id) : undefined;
                      return (
                        <div key={m.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-700">
                          {person ? (
                            <label className="flex items-center gap-2">
                              <input type="checkbox" checked={!!chosen} disabled={pending} onChange={(e) => togglePerson(person.id, e.target.checked)} />
                              <span>
                                Add <strong>{person.name}</strong>
                                {person.title ? `, ${person.title}` : ""} ({count(m.tasks, "task")}){person.hasAccount ? " · has a portal account" : ""}
                              </span>
                            </label>
                          ) : (
                            <span>
                              <strong>{m.name}</strong> ({count(m.tasks, "task")})
                              {preview!.canManage && (
                                <span className="text-xs text-warn-700">
                                  {" "}
                                  {m.ambiguous
                                    ? "More than one person in People has this name: add the right one on the Team tab."
                                    : "Not in People under this name. A Super Admin can add them in Admin → People, spelled as in Jira."}
                                </span>
                              )}
                            </span>
                          )}
                          {person && chosen && (
                            <label className="flex items-center gap-1 text-xs text-slate-600">
                              Role
                              <select value={chosen.roleId} onChange={(e) => setRole(person.id, e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                                <option value="">Pick a role</option>
                                {preview!.roles.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                        </div>
                      );
                    })}
                    {roleProblem && <p className="text-xs text-warn-700">{roleProblem}</p>}
                  </fieldset>
                )}
                {plan.progressStatuses.length > 0 && (
                  <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
                    <legend className="px-1 text-sm font-medium text-slate-800">Statuses in progress</legend>
                    <p className="text-xs text-slate-600">
                      Jira counts these as in progress. A task earns its story points only at 100%, so count one as complete only when no work or testing is left.
                      {preview!.canManage ? " Your choice is kept for the next import and the live sync." : " The project's PM can change this."}
                    </p>
                    {plan.progressStatuses.map((s) => (
                      <label key={s.name} className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                        <span>
                          <strong>{s.name}</strong> ({count(s.issues, "issue")}) counts as
                        </span>
                        <select
                          value={s.complete ? "complete" : "progress"}
                          disabled={pending || !preview!.canManage}
                          onChange={(e) => setComplete(s.name, e.target.value === "complete")}
                          className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                        >
                          <option value="progress">In progress</option>
                          <option value="complete">Complete (100%)</option>
                        </select>
                      </label>
                    ))}
                  </fieldset>
                )}
                {plan.epicTasks.length > 0 && !ticked.epics && (
                  <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    {plan.epicTasks.length === 1 ? "1 epic is" : `${plan.epicTasks.length} epics are`} already in the task list ({plan.epicTasks.join(", ")}). If you don&apos;t want them counted, tick them on this page and delete
                    them; the import won&apos;t add them back.
                  </p>
                )}
                {adding.length > 0 && (
                  <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">New task</th>
                          <th className="px-3 py-2 font-medium">Points</th>
                          <th className="px-3 py-2 font-medium">Sprint</th>
                          <th className="px-3 py-2 font-medium">Assignee</th>
                          <th className="px-3 py-2 font-medium">Progress</th>
                          <th className="px-3 py-2 font-medium">Hours</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adding.map((i) => (
                          <tr key={i.key} className="border-t border-slate-100">
                            <td className="px-3 py-1.5 text-slate-800">
                              <span className="font-mono text-xs text-slate-500">{i.key}</span> {i.summary}
                            </td>
                            <td className="px-3 py-1.5 text-slate-700">{valueOf(i, "storyPoints")}</td>
                            <td className="px-3 py-1.5 text-slate-700">{i.set.sprintId ? valueOf(i, "sprint") : "Backlog"}</td>
                            <td className="px-3 py-1.5 text-slate-700">{i.set.personId ? valueOf(i, "assignee") : "Unassigned"}</td>
                            <td className="px-3 py-1.5 text-slate-700">{i.set.pctComplete !== undefined ? valueOf(i, "pctComplete") : "0%"}</td>
                            <td className="px-3 py-1.5 text-slate-700">{valueOf(i, "actualHours")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {changed.length > 0 && (
                  <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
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
                        <li key={u.key}>
                          {u.key} {u.title}: {u.notes.join("; ")}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 bg-white"
                disabled={pending}
                onClick={() => {
                  reset();
                  setOpen(false);
                }}
              >
                Close
              </button>
              {canApply && (
                <button type="button" className="rounded-xl bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50" disabled={pending || !!sprintProblem || !!roleProblem} onClick={apply}>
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
