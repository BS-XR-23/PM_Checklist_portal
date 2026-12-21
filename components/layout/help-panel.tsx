"use client";

import { useEffect, useRef, useState } from "react";
import { helpTopicFor, topicFromHref, type HelpTopic } from "@/lib/help-core";
import { IconX } from "./icons";
import { errorText } from "@/lib/user-error";

/**
 * The "?" panel (roadmap P5.5): the user guide's section about this page, on
 * the right-hand side. It doesn't block the page, so it can stay open while
 * working. Links to other sections open inside the panel.
 */
export function HelpPanel({ pathname, onClose }: { pathname: string; onClose: () => void }) {
  // The sections opened so far, for Back. The last one is showing.
  const [trail, setTrail] = useState(() => [helpTopicFor(pathname)]);
  const [shown, setShown] = useState<HelpTopic | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const topic = trail[trail.length - 1];

  // Move the keyboard into the panel, and back to the "?" on closing.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    panel?.focus();
    return () => {
      if (panel?.contains(document.activeElement) || document.activeElement === document.body) before?.focus?.();
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/help?topic=${encodeURIComponent(topic)}`, { signal: abort.signal });
        // A signed-out request is redirected to the login page by the middleware.
        if (res.status === 401 || res.redirected) throw new Error("You've been signed out. Reload the page to sign in again.");
        if (!res.ok) throw new Error("This part of the guide couldn't be opened.");
        setShown((await res.json()) as HelpTopic);
        bodyRef.current?.scrollTo({ top: 0 });
      } catch (e) {
        if (abort.signal.aborted) return;
        setShown(null);
        setError(e instanceof TypeError ? "Couldn't reach the portal. Check your connection and try again." : errorText(e, "Help couldn't be opened."));
      }
    })();
    return () => abort.abort();
  }, [topic, attempt]);

  const go = (to: string) => setTrail((t) => (t[t.length - 1] === to ? t : [...t, to]));

  function onLinkClick(e: React.MouseEvent) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const to = topicFromHref((e.target as HTMLElement).closest("a")?.getAttribute("href") ?? null);
    if (!to) return;
    e.preventDefault();
    go(to);
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Help"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-slate-200 bg-white shadow-xl outline-none sm:w-[440px] print:hidden"
    >
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
        <p className="flex-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Help</p>
        {trail.length > 1 && (
          <button type="button" onClick={() => setTrail((t) => t.slice(0, -1))} className="text-xs font-medium text-slate-600 hover:text-slate-900">
            ← Back
          </button>
        )}
        <button type="button" aria-label="Close help" onClick={onClose} className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
          <IconX width={18} height={18} />
        </button>
      </div>

      <div ref={bodyRef} className="flex-1 overflow-y-auto overscroll-contain px-5 py-4" aria-busy={!shown && !error}>
        {error ? (
          <div className="text-sm text-slate-600">
            <p>{error}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="mt-2 font-medium text-indigo-600 underline">
              Try again
            </button>
          </div>
        ) : shown ? (
          <div onClick={onLinkClick}>
            {shown.parent && (
              <a href={`/help#${shown.parent.topic}`} className="text-xs text-slate-500 hover:text-slate-800 hover:underline">
                {shown.parent.title}
              </a>
            )}
            <h2 className="mb-3 text-base font-bold text-slate-900">{shown.title}</h2>
            <div className="guide" dangerouslySetInnerHTML={{ __html: shown.html }} />
          </div>
        ) : (
          <p className="text-sm text-slate-500">Loading…</p>
        )}
      </div>

      <div className="border-t border-slate-100 px-5 py-3">
        {/* A new tab, so the page being worked on stays open. */}
        <a href={`/help#${topic}`} target="_blank" rel="noreferrer" className="text-sm font-medium text-indigo-600 hover:underline">
          Open the full guide
        </a>
      </div>
    </div>
  );
}
