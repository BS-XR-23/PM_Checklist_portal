"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { IconAlertTriangle, IconX } from "@/components/layout/icons";
import { errorText, isRedirectSignal, isServerError, userMessage } from "@/lib/user-error";

const EVENT = "portal:action-error";

/** Shows why something failed, over the page, for places with no spot of their own for it. */
export function showActionError(err: unknown) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: errorText(err, "That didn't work.") }));
}

/**
 * React's useTransition for work that calls a server action. React replaces the
 * whole page with the error screen when that work fails and nothing catches it;
 * this shows the reason over the page instead. Components that catch errors to
 * show them in place still do.
 */
export function useActionTransition(): [boolean, (work: () => unknown) => void] {
  const [pending, startTransition] = useTransition();
  const start = useCallback(
    (work: () => unknown) =>
      startTransition(async () => {
        try {
          await work();
        } catch (err) {
          // redirect() after a save arrives as an error that Next.js has to handle.
          if (isRedirectSignal(err)) throw err;
          showActionError(err);
        }
      }),
    [startTransition]
  );
  return [pending, start];
}

/** The message itself, once for the whole portal (app/providers.tsx). */
export function ActionErrorNotice() {
  const [message, setMessage] = useState<string | null>(null);
  const pathname = usePathname();

  useEffect(() => setMessage(null), [pathname]);

  useEffect(() => {
    const onError = (e: Event) => setMessage((e as CustomEvent<string>).detail);
    // An action nobody waited for, such as one a dropdown calls directly.
    const onRejection = (e: PromiseRejectionEvent) => {
      if (isRedirectSignal(e.reason) || !isServerError(e.reason)) return;
      setMessage(errorText(e.reason, "That didn't work."));
      if (userMessage(e.reason) !== null) e.preventDefault();
    };
    window.addEventListener(EVENT, onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener(EVENT, onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return (
    <div role="alert" className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex justify-center px-4">
      {message && (
        <div className="pointer-events-auto flex max-w-lg items-start gap-2.5 rounded-lg border border-risk-200 bg-white px-4 py-3 text-sm text-slate-800 shadow-lg">
          <IconAlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-risk-600" />
          <p className="min-w-0 break-words">{message}</p>
          <button type="button" aria-label="Close message" onClick={() => setMessage(null)} className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700">
            <IconX className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
