"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { DIALOG_BACKDROP, FOCUS_RING } from "@/components/ui/dashboard";

/**
 * The portal's "Are you sure?" question, in place of the browser's own
 * confirm() box. `await confirmAction("Delete this report?")` resolves true
 * on the confirm button and false on Cancel, Escape or a click outside.
 *
 * One <ConfirmHost /> (in app/providers.tsx) draws the dialog for the whole
 * app. The question's first sentence becomes the title and the rest the
 * explanation; the confirm button is named after the question's verb
 * ("Delete", "Close", …) and is red for destructive ones.
 */
export type ConfirmOptions = {
  /** The confirm button's text. Default: the question's first word, e.g. "Delete". */
  confirmLabel?: string;
  /** A red confirm button. Default: true for delete, remove, reset, retire and turn off. */
  danger?: boolean;
};

type Request = { title: string; body: string; confirmLabel: string; danger: boolean; resolve: (ok: boolean) => void };

let show: ((r: Request) => void) | null = null;

const DANGER = /^(permanently |delete|remove|reset|retire|turn off|de-escalate)/i;
const VERBS = ["Delete", "Remove", "Merge", "Reset", "Retire", "Run", "Replace", "Turn off", "Start", "Close", "Reopen", "Save", "Mark", "Make", "Fill", "De-escalate"];

/** Splits "Delete X? It can't be undone." into a title and the explanation. */
export function splitQuestion(message: string): { title: string; body: string } {
  const m = message.match(/^(.+?[?!.])\s+([\s\S]+)$/);
  return m ? { title: m[1], body: m[2] } : { title: message, body: "" };
}

/** The confirm button's text for a question: its leading verb, else "Continue". */
export function confirmLabelFor(message: string): string {
  const text = message.replace(/^permanently\s+/i, "");
  return VERBS.find((v) => text.toLowerCase().startsWith(`${v.toLowerCase()} `)) ?? "Continue";
}

export function isDangerous(message: string): boolean {
  return DANGER.test(message.trim());
}

export function confirmAction(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  // No host on the page (shouldn't happen): fall back to the browser's box.
  if (!show) return Promise.resolve(window.confirm(message));
  const { title, body } = splitQuestion(message);
  const request = {
    title,
    body,
    confirmLabel: options.confirmLabel ?? confirmLabelFor(message),
    danger: options.danger ?? isDangerous(message),
  };
  return new Promise((resolve) => show?.({ ...request, resolve }));
}

export function ConfirmHost() {
  const [queue, setQueue] = useState<Request[]>([]);
  const current = queue[0] ?? null;
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    show = (r) => setQueue((q) => [...q, r]);
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (!current) return;
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A destructive question starts on Cancel, so Enter doesn't delete by accident.
    (current.danger ? cancelRef : confirmRef).current?.focus();
  }, [current]);

  function answer(ok: boolean) {
    if (!current) return;
    current.resolve(ok);
    setQueue((q) => q.slice(1));
    returnFocus.current?.focus?.();
  }

  if (!current) return null;
  return (
    <div
      className={clsx(DIALOG_BACKDROP, "z-[70]")}
      onMouseDown={(e) => e.target === e.currentTarget && answer(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          answer(false);
        }
        // Keep Tab inside the two buttons.
        if (e.key === "Tab") {
          const order = [cancelRef.current, confirmRef.current];
          const i = order.indexOf(document.activeElement as HTMLButtonElement);
          e.preventDefault();
          order[(i + 1) % 2]?.focus();
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={current.body ? "confirm-body" : undefined}
        className="m-auto w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className={clsx("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", current.danger ? "bg-risk-50 text-risk-600" : "bg-brand-50 text-brand-600")}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {current.danger ? (
                <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              ) : (
                <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" />
              )}
            </svg>
          </span>
          <div className="min-w-0 pt-0.5">
            <h2 id="confirm-title" className="break-words text-lg font-bold text-slate-900">
              {current.title}
            </h2>
            {current.body && (
              <p id="confirm-body" className="mt-1 break-words text-sm text-slate-600">
                {current.body}
              </p>
            )}
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => answer(false)}
            className={clsx("min-h-9 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50", FOCUS_RING)}
          >
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={() => answer(true)}
            className={clsx(
              "min-h-9 rounded-xl px-4 py-2 text-sm font-semibold text-white",
              FOCUS_RING,
              current.danger ? "bg-risk-600 hover:bg-risk-700 focus-visible:ring-risk-500" : "bg-brand-600 hover:bg-brand-700"
            )}
          >
            {current.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
