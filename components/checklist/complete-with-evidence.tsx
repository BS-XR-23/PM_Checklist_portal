"use client";

import { useRef, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import clsx from "clsx";
import { completeChecklistItemWithEvidence } from "@/app/projects/[projectId]/checklist-actions";
import { ACCEPT_ATTRIBUTE, MAX_FILE_BYTES, formatBytes } from "@/lib/evidence-files-core";
import { errorText } from "@/lib/user-error";

const inputClass = "rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";

/**
 * A link box or a file drop zone — the evidence half of "complete with
 * evidence" and of logging a recurring item. Drag a file onto it, or click
 * to choose one; typing a link clears the file and the other way round.
 */
export function EvidenceInput({
  link,
  file,
  onLink,
  onFile,
  disabled,
}: {
  link: string;
  file: File | null;
  onLink: (v: string) => void;
  onFile: (f: File | null) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [tooBig, setTooBig] = useState(false);
  const pick = (f: File | undefined | null) => {
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) {
      setTooBig(true);
      return;
    }
    setTooBig(false);
    onFile(f);
    onLink("");
  };

  return (
    <div className="space-y-1.5">
      {file ? (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-sm text-emerald-800">
          <span className="min-w-0 flex-1 truncate">
            {file.name} <span className="text-emerald-600">({formatBytes(file.size)})</span>
          </span>
          <button type="button" className="text-xs font-medium text-emerald-700 hover:underline" disabled={disabled} onClick={() => onFile(null)}>
            Remove
          </button>
        </div>
      ) : (
        <>
          <input
            value={link}
            disabled={disabled}
            placeholder="Paste a link: https://…"
            onChange={(e) => onLink(e.target.value)}
            className={clsx(inputClass, "w-full")}
          />
          <div
            role="button"
            tabIndex={0}
            onClick={() => !disabled && inputRef.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pick(e.dataTransfer.files?.[0]);
            }}
            className={clsx(
              "cursor-pointer rounded-md border border-dashed px-2.5 py-2 text-center text-xs",
              dragging ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-300 text-slate-500 hover:bg-slate-50"
            )}
          >
            …or drop a file here, or click to choose one (up to {MAX_FILE_BYTES / 1024 / 1024} MB)
          </div>
          <input ref={inputRef} type="file" accept={ACCEPT_ATTRIBUTE} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        </>
      )}
      {tooBig && <p className="text-xs text-rose-600">That file is over {MAX_FILE_BYTES / 1024 / 1024} MB.</p>}
    </div>
  );
}

export function evidenceFormData(fields: Record<string, string>, file: File | null): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  if (file) fd.set("file", file);
  return fd;
}

/** One click to finish an item: Completed, today, you as owner, and the evidence. */
export function CompleteWithEvidenceButton({ itemId, itemText, today }: { itemId: string; itemText: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  const close = () => {
    setOpen(false);
    setError(null);
  };
  const submit = () =>
    startTransition(async () => {
      setError(null);
      try {
        await completeChecklistItemWithEvidence(itemId, evidenceFormData({ link, date, notes }, file));
        setLink("");
        setFile(null);
        setNotes("");
        close();
      } catch (e) {
        setError(errorText(e, "Couldn't complete the item."));
      }
    });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md border border-emerald-300 bg-white px-2 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
        title="Mark Completed with today's date, you as owner, and a link or file as evidence"
      >
        Complete
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4" onClick={close}>
          <div className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Complete with evidence">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Complete with evidence</h3>
              <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{itemText}</p>
            </div>
            <EvidenceInput link={link} file={file} onLink={setLink} onFile={setFile} disabled={pending} />
            <div className="flex gap-2">
              <label className="block">
                <span className="mb-0.5 block text-[11px] text-slate-500">Done on</span>
                <input type="date" value={date} disabled={pending} onChange={(e) => setDate(e.target.value)} className={inputClass} />
              </label>
              <label className="block flex-1">
                <span className="mb-0.5 block text-[11px] text-slate-500">Note (optional)</span>
                <input value={notes} disabled={pending} onChange={(e) => setNotes(e.target.value)} className={clsx(inputClass, "w-full")} />
              </label>
            </div>
            <p className="text-[11px] text-slate-500">You become the owner if your account is linked to a person.</p>
            {error && <p className="text-xs text-rose-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={close} disabled={pending} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={pending || (!file && !link.trim())}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {pending ? (file ? "Uploading…" : "Saving…") : "Complete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
