"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import type { ImportPreview } from "@/lib/register-import";
import { applyRegisterImport, previewRegisterImport } from "@/app/projects/[projectId]/import-actions";
import { errorText } from "@/lib/user-error";
import { DIALOG_BACKDROP } from "@/components/ui/dashboard";

const STATUS_STYLE = { new: "bg-good-50 text-good-700", duplicate: "bg-slate-100 text-slate-500", error: "bg-risk-50 text-risk-700" };
const STATUS_LABEL = { new: "Will add", duplicate: "Skip", error: "Fix first" };

/**
 * "Paste or import": paste rows copied from Excel (with the heading row), or
 * upload the filled template. Shows every row first: what will be added, what's
 * a duplicate, and what needs fixing. Nothing is saved until "Add".
 */
export function RegisterImportButton({ projectId, register, label }: { projectId: string; register: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"paste" | "file">("paste");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  const formData = () => {
    const fd = new FormData();
    if (mode === "file" && file) fd.set("file", file);
    else fd.set("text", text);
    return fd;
  };
  const check = () =>
    startTransition(async () => {
      setError(null);
      setMessage(null);
      try {
        setPreview(await previewRegisterImport(projectId, register, formData()));
      } catch (e) {
        setPreview(null);
        setError(errorText(e));
      }
    });
  const add = () =>
    startTransition(async () => {
      setError(null);
      try {
        const r = await applyRegisterImport(projectId, register, formData());
        setMessage(`Added ${r.added} row${r.added === 1 ? "" : "s"}${r.skipped ? `; skipped ${r.skipped}` : ""}.`);
        setPreview(null);
        setText("");
        setFile(null);
        router.refresh();
      } catch (e) {
        setError(errorText(e));
      }
    });

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
        Paste or import
      </button>
      {open && (
        <div className={DIALOG_BACKDROP} onClick={() => !pending && setOpen(false)}>
          <div className="m-auto w-full max-w-5xl space-y-4 rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Import ${label}`}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Add {label} in bulk</h3>
                <p className="mt-1 text-sm text-slate-600">
                  Copy the rows from Excel, <strong>including the heading row</strong>, and paste them here, or fill in the template and upload it. Rows already in the register are
                  skipped.
                </p>
              </div>
              <a href={`/api/projects/${projectId}/import-template/${register}`} className="shrink-0 text-sm font-medium text-brand-700 hover:underline">
                Download template
              </a>
            </div>

            <div className="flex gap-2 text-sm">
              {(["paste", "file"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    setPreview(null);
                  }}
                  className={clsx("rounded-full border px-3 py-1", mode === m ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 text-slate-600")}
                >
                  {m === "paste" ? "Paste rows" : "Upload file"}
                </button>
              ))}
            </div>
            {mode === "paste" ? (
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setPreview(null);
                }}
                placeholder={"Description\tImpact\tOwner\n…"}
                className="h-40 w-full rounded-md border border-slate-300 p-2 font-mono text-xs"
              />
            ) : (
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setPreview(null);
                }}
                className="block text-sm"
              />
            )}
            {error && <p className="text-sm text-risk-600">{error}</p>}
            {message && <p className="rounded-md bg-good-50 px-3 py-2 text-sm text-good-800">{message}</p>}

            {preview && (
              <div className="space-y-2">
                <p className="text-sm text-slate-700">
                  <strong>{preview.counts.new}</strong> to add · {preview.counts.duplicate} duplicate · {preview.counts.error} need fixing
                  {preview.ignoredHeaders.length ? <span className="text-slate-500"> · ignored columns: {preview.ignoredHeaders.join(", ")}</span> : null}
                </p>
                <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-2 py-2 font-medium">Row</th>
                        <th className="px-2 py-2 font-medium">Result</th>
                        {preview.columns.map((c) => (
                          <th key={c.key} className="px-2 py-2 font-medium whitespace-nowrap">
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((r) => (
                        <tr key={r.line} className="border-t border-slate-100 align-top">
                          <td className="px-2 py-1.5 text-slate-400">{r.line}</td>
                          <td className="px-2 py-1.5">
                            <span className={clsx("rounded-full px-2 py-0.5 font-medium whitespace-nowrap", STATUS_STYLE[r.status])}>{STATUS_LABEL[r.status]}</span>
                            {r.problems.length > 0 && <p className={clsx("mt-1", r.status === "error" ? "text-risk-600" : "text-slate-500")}>{r.problems.join("; ")}</p>}
                          </td>
                          {preview.columns.map((c) => (
                            <td key={c.key} className="max-w-[16rem] truncate px-2 py-1.5 text-slate-700" title={r.display[c.key]}>
                              {r.display[c.key]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 bg-white" disabled={pending} onClick={() => setOpen(false)}>
                Close
              </button>
              <button
                type="button"
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 bg-white"
                disabled={pending || (mode === "paste" ? !text.trim() : !file)}
                onClick={check}
              >
                {pending && !preview ? "Checking…" : "Check rows"}
              </button>
              {preview && preview.counts.new > 0 && (
                <button type="button" className="rounded-xl bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50" disabled={pending} onClick={add}>
                  {pending ? "Adding…" : `Add ${preview.counts.new} row${preview.counts.new === 1 ? "" : "s"}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
