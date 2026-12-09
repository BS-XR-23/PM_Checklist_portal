"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { parseMeetingNotes, type DraftKind, type MeetingDraft } from "@/lib/meeting-notes";
import { saveMeetingNotes } from "./meeting-notes-actions";

const KIND_LABEL: Record<DraftKind, string> = { action: "Action item", decision: "Decision", risk: "Risk" };
const KIND_STYLE: Record<DraftKind, string> = { action: "bg-blue-50 text-blue-700", decision: "bg-violet-50 text-violet-700", risk: "bg-amber-50 text-amber-700" };
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const cell = "rounded-md border border-slate-300 px-2 py-1 text-sm";

type Row = MeetingDraft & { include: boolean };

/** Paste minutes; Action:/Decision:/Risk: lines become drafts to check and save. */
export function MeetingNotesButton({ projectId, people, allowed }: { projectId: string; people: { id: string; name: string }[]; allowed: Record<DraftKind, boolean> }) {
  const router = useRouter();
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const [open, setOpen] = useState(false);
  const [meetingDate, setMeetingDate] = useState(todayStr);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ignored, setIgnored] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const read = () => {
    setError(null);
    setMessage(null);
    const { drafts, ignoredLines } = parseMeetingNotes(text, new Date(`${meetingDate}T00:00:00`), people);
    setRows(drafts.map((d) => ({ ...d, include: allowed[d.kind] })));
    setIgnored(ignoredLines);
    if (drafts.length === 0) setError("No lines start with Action:, Decision: or Risk:.");
  };
  const update = (i: number, patch: Partial<Row>) => setRows((r) => (r ? r.map((x, j) => (j === i ? { ...x, ...patch } : x)) : r));
  const chosen = (rows ?? []).filter((r) => r.include && r.text.trim());

  const save = () =>
    startTransition(async () => {
      setError(null);
      try {
        const r = await saveMeetingNotes(projectId, {
          meetingDate,
          title,
          drafts: chosen.map((d) => ({ kind: d.kind, text: d.text, ownerPersonId: d.ownerPersonId, dueDate: d.dueDate })),
        });
        setMessage(`Saved ${r.actions} action item(s), ${r.decisions} decision(s) and ${r.risks} risk(s).`);
        setRows(null);
        setText("");
        router.refresh();
      } catch (e) {
        setError(errText(e));
      }
    });

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
        Import meeting notes
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/30 p-4" onClick={() => !pending && setOpen(false)}>
          <div className="my-8 w-full max-w-4xl space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Import meeting notes">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Import meeting notes</h3>
              <p className="mt-1 text-sm text-slate-600">
                Paste the minutes. Lines starting <code>Action:</code>, <code>Decision:</code> or <code>Risk:</code> become items; <code>@name</code> is the owner and{" "}
                <code>by Friday</code>, <code>by 15 Dec</code> or <code>by 15/12</code> the due date. Check them before saving.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <label className="text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">Meeting date</span>
                <input type="date" value={meetingDate} onChange={(e) => setMeetingDate(e.target.value)} className={cell} />
              </label>
              <label className="min-w-[16rem] flex-1 text-sm">
                <span className="mb-1 block text-xs font-medium text-slate-600">Meeting (optional)</span>
                <input value={title} placeholder="Sprint 4 review" onChange={(e) => setTitle(e.target.value)} className={clsx(cell, "w-full")} />
              </label>
            </div>
            <textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setRows(null);
              }}
              placeholder={"Action: Send the UAT build @Mitu by Friday\nDecision: Use the vendor's mock API\nRisk: Content may arrive late @Rafi"}
              className="h-40 w-full rounded-md border border-slate-300 p-2 text-sm"
            />
            {error && <p className="text-sm text-rose-600">{error}</p>}
            {message && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p>}

            {rows && rows.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm text-slate-700">
                  {rows.length} item{rows.length === 1 ? "" : "s"} found{ignored ? ` · ${ignored} other line${ignored === 1 ? "" : "s"} left out` : ""}
                </p>
                <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-2 py-2" />
                        <th className="px-2 py-2 font-medium">Type</th>
                        <th className="px-2 py-2 font-medium">Item</th>
                        <th className="px-2 py-2 font-medium">Owner</th>
                        <th className="px-2 py-2 font-medium">Due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i} className={clsx("border-t border-slate-100 align-top", !r.include && "opacity-50")}>
                          <td className="px-2 py-1.5">
                            <input type="checkbox" checked={r.include} disabled={!allowed[r.kind]} onChange={(e) => update(i, { include: e.target.checked })} aria-label="Include" />
                          </td>
                          <td className="px-2 py-1.5">
                            <select value={r.kind} onChange={(e) => update(i, { kind: e.target.value as DraftKind, include: allowed[e.target.value as DraftKind] })} className={clsx(cell, KIND_STYLE[r.kind])}>
                              {(Object.keys(KIND_LABEL) as DraftKind[]).map((k) => (
                                <option key={k} value={k} disabled={!allowed[k]}>
                                  {KIND_LABEL[k]}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <input value={r.text} onChange={(e) => update(i, { text: e.target.value })} className={clsx(cell, "w-full min-w-[16rem]")} />
                          </td>
                          <td className="px-2 py-1.5">
                            <select value={r.ownerPersonId ?? ""} onChange={(e) => update(i, { ownerPersonId: e.target.value || null, unmatchedOwner: null })} className={cell}>
                              <option value="">{r.unmatchedOwner ? `"${r.unmatchedOwner}"? pick…` : "No owner"}</option>
                              {people.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            {r.kind === "action" ? (
                              <input type="date" value={r.dueDate ?? ""} onChange={(e) => update(i, { dueDate: e.target.value || null })} className={cell} />
                            ) : (
                              <span className="text-xs text-slate-400">{r.kind === "decision" ? "meeting date" : "—"}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50" disabled={pending} onClick={() => setOpen(false)}>
                Close
              </button>
              <button type="button" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50" disabled={!text.trim()} onClick={read}>
                Read notes
              </button>
              {rows && chosen.length > 0 && (
                <button type="button" className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50" disabled={pending} onClick={save}>
                  {pending ? "Saving…" : `Save ${chosen.length} item${chosen.length === 1 ? "" : "s"}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
