"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { parseMeetingNotes, type DraftKind, type MeetingDraft } from "@/lib/meeting-notes";
import type { AiMeetingDraft } from "@/lib/meeting-notes-ai";
import { saveMeetingNotes } from "./meeting-notes-actions";
import { MeetingNotesAi } from "./meeting-notes-ai";
import { errorText } from "@/lib/user-error";
import { DIALOG_BACKDROP } from "@/components/ui/dashboard";

const KIND_LABEL: Record<DraftKind, string> = { action: "Action item", decision: "Decision", risk: "Risk" };
const KIND_STYLE: Record<DraftKind, string> = { action: "bg-brand-50 text-brand-700", decision: "bg-violet-50 text-violet-700", risk: "bg-warn-50 text-warn-700" };
const cell = "rounded-md border border-slate-300 px-2 py-1 text-sm";

type Row = MeetingDraft & { include: boolean; flags?: string[] };

/**
 * Paste minutes; Action:/Decision:/Risk: lines become drafts to check and
 * save. With `ai` (the project's PM or a Super Admin, AI assistant on),
 * free-form notes can be read by the in-browser model instead
 * (meeting-notes-ai.tsx), into the same review table.
 */
export function MeetingNotesButton({
  projectId,
  people,
  allowed,
  ai = false,
}: {
  projectId: string;
  people: { id: string; name: string }[];
  allowed: Record<DraftKind, boolean>;
  ai?: boolean;
}) {
  const router = useRouter();
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const [open, setOpen] = useState(false);
  const [meetingDate, setMeetingDate] = useState(todayStr);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ignored, setIgnored] = useState(0);
  const [fromAi, setFromAi] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  const read = () => {
    setError(null);
    setMessage(null);
    const { drafts, ignoredLines } = parseMeetingNotes(text, new Date(`${meetingDate}T00:00:00`), people);
    setRows(drafts.map((d) => ({ ...d, include: allowed[d.kind] })));
    setIgnored(ignoredLines);
    setFromAi(false);
    if (drafts.length === 0) setError("No lines start with Action:, Decision: or Risk:.");
  };
  const readWithAi = (drafts: AiMeetingDraft[]) => {
    setMessage(null);
    // Items not found in the notes start unticked, as do kinds this user can't save.
    setRows(drafts.map(({ grounded, quote: _quote, ...d }) => ({ ...d, include: allowed[d.kind] && grounded })));
    setIgnored(0);
    setFromAi(true);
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
        setError(errorText(e));
      }
    });

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
        Import meeting notes
      </button>
      {open && (
        <div className={DIALOG_BACKDROP} onClick={() => !pending && !aiBusy && setOpen(false)}>
          <div className="m-auto w-full max-w-4xl space-y-4 rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Import meeting notes">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Import meeting notes</h3>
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
              readOnly={aiBusy}
              onChange={(e) => {
                setText(e.target.value);
                setRows(null);
              }}
              placeholder={"Action: Send the UAT build @Mitu by Friday\nDecision: Use the vendor's mock API\nRisk: Content may arrive late @Rafi"}
              className="h-40 w-full rounded-md border border-slate-300 p-2 text-sm"
            />
            {ai && (
              <MeetingNotesAi
                text={text}
                meetingDate={meetingDate}
                people={people}
                onRows={readWithAi}
                onBusy={(b) => {
                  setAiBusy(b);
                  if (b) setError(null);
                }}
              />
            )}
            {error && <p className="text-sm text-risk-600">{error}</p>}
            {message && <p className="rounded-md bg-good-50 px-3 py-2 text-sm text-good-800">{message}</p>}

            {rows && rows.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm text-slate-700">
                  {rows.length} item{rows.length === 1 ? "" : "s"} found{ignored ? ` · ${ignored} other line${ignored === 1 ? "" : "s"} left out` : ""}
                  {fromAi && <span className="text-warn-700"> · read by AI: check the type, wording, owner and date of every row</span>}
                </p>
                <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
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
                            {r.flags?.map((f) => (
                              <p key={f} className="mt-0.5 text-xs text-warn-700">
                                {f}
                              </p>
                            ))}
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
              <button type="button" className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 bg-white" disabled={pending || aiBusy} onClick={() => setOpen(false)}>
                Close
              </button>
              <button type="button" className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 bg-white" disabled={!text.trim() || aiBusy} onClick={read}>
                Read notes
              </button>
              {rows && chosen.length > 0 && (
                <button type="button" className="rounded-xl bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50" disabled={pending || aiBusy} onClick={save}>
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
