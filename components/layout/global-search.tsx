"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import clsx from "clsx";
import type { AccessSubject } from "@/lib/access-core";
import { SEARCH_TYPE_LABELS, cleanQuery, queryWords, searchPlaceholder, type SearchHit, type SearchResponse, type SearchType } from "@/lib/search-core";
import { IconAlertTriangle, IconBuilding, IconClipboardList, IconGrid, IconIdCard, IconRefresh, IconSearch, IconTarget } from "./icons";
import { errorText } from "@/lib/user-error";

const TYPE_ICON: Record<SearchType, (props: React.SVGProps<SVGSVGElement>) => React.ReactElement> = {
  project: IconGrid,
  deal: IconTarget,
  client: IconBuilding,
  person: IconIdCard,
  risk: IconAlertTriangle,
  cr: IconRefresh,
  task: IconClipboardList,
};

const DEBOUNCE_MS = 180;

/** "⌘K" on a Mac, "Ctrl K" elsewhere. Empty until mounted: the server can't tell. */
export function useSearchShortcut(): string {
  const [label, setLabel] = useState("");
  useEffect(() => setLabel(/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"), []);
  return label;
}

/**
 * The Ctrl+K search dialog (roadmap P5.1). Results come from /api/search,
 * already limited to what the user can open. Type, arrow keys to choose, Enter
 * to open, Esc to close.
 */
export function GlobalSearch({ viewer, onClose }: { viewer: AccessSubject; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Enter pressed before the results arrived: open the first one when they do.
  const openWhenReady = useRef(false);

  const q = cleanQuery(query);
  const searchable = queryWords(q).length > 0;
  // Results for an earlier query stay on screen while the next ones load, but can't be opened with Enter.
  const ready = searchable && result?.q === q;
  const groups = searchable && result ? result.groups : [];
  const hits = groups.flatMap((g) => g.hits);

  function open(hit: SearchHit) {
    onClose();
    router.push(hit.href);
  }

  // Focus the box, keep the page behind still, and give focus back on closing.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    inputRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  useEffect(() => {
    setError(null);
    if (!searchable) {
      setResult(null);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: abort.signal });
        // A signed-out request is redirected to the login page by the middleware.
        if (res.status === 401 || res.redirected) throw new Error("You've been signed out. Reload the page to sign in again.");
        if (!res.ok) throw new Error("Search isn't working right now. Try again in a moment.");
        const data = (await res.json()) as SearchResponse;
        setResult(data);
        setSelected(0);
        const first = data.groups[0]?.hits[0];
        if (openWhenReady.current && first) {
          onClose();
          router.push(first.href);
        }
        openWhenReady.current = false;
      } catch (e) {
        if (abort.signal.aborted) return;
        openWhenReady.current = false;
        setResult(null);
        setError(e instanceof TypeError ? "Couldn't reach the portal. Check your connection and try again." : errorText(e, "Search failed."));
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
    // onClose and router only matter when the results arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, searchable]);

  useEffect(() => {
    // Back at the first result, show its group heading too.
    if (selected === 0) listRef.current?.scrollTo({ top: 0 });
    else listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (hits.length) setSelected((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (ready && hits[selected]) open(hits[selected]);
      else if (searchable && !ready && !error) openWhenReady.current = true;
    } else if (e.key === "Tab") {
      // The dialog is used from the search box; Tab would leave it for the page behind.
      e.preventDefault();
    }
  }

  let index = -1;
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/30 p-3 pt-[8vh] sm:pt-[14vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Search the portal" onKeyDown={onKeyDown} className="flex max-h-[75vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4">
          <IconSearch className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              openWhenReady.current = false;
              setQuery(e.target.value);
            }}
            placeholder={searchPlaceholder(viewer)}
            role="combobox"
            aria-label="Search"
            aria-expanded={hits.length > 0}
            aria-controls="global-search-results"
            aria-activedescendant={hits[selected] ? `global-search-hit-${selected}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            // 16px on phones: iOS zooms the page into anything smaller.
            className="min-w-0 flex-1 bg-transparent py-3.5 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-sm"
          />
          <button type="button" onClick={onClose} className="shrink-0 rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-50">
            <span className="hidden sm:inline">Esc</span>
            <span className="sm:hidden">Close</span>
          </button>
        </div>

        <div ref={listRef} id="global-search-results" role="listbox" aria-label="Search results" className="overflow-y-auto">
          {groups.map((g) => {
            const Icon = TYPE_ICON[g.type];
            return (
              <div key={g.type} role="group" aria-label={SEARCH_TYPE_LABELS[g.type]} className="border-b border-slate-50 px-2 py-2 last:border-0">
                <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{SEARCH_TYPE_LABELS[g.type]}</p>
                {g.hits.map((h) => {
                  const i = ++index;
                  const active = i === selected;
                  return (
                    <Link
                      key={h.id}
                      id={`global-search-hit-${i}`}
                      href={h.href}
                      prefetch={false}
                      role="option"
                      aria-selected={active}
                      tabIndex={-1}
                      onMouseMove={() => !active && setSelected(i)}
                      // Ctrl/⌘-click opens a new tab: leave the search open for the next one.
                      onClick={(e) => !(e.metaKey || e.ctrlKey || e.shiftKey) && onClose()}
                      className={clsx("flex items-center gap-2.5 rounded-md px-2 py-2", active && "bg-slate-100")}
                    >
                      <Icon className="shrink-0 text-slate-400" width={16} height={16} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">{h.label}</span>
                        {h.detail && <span className="block truncate text-xs text-slate-500">{h.detail}</span>}
                      </span>
                      {h.tag && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{h.tag}</span>}
                    </Link>
                  );
                })}
                {g.more > 0 && <p className="px-2 pt-1 text-xs text-slate-500">{g.more}
                    {g.moreAtLeast ? "+" : ""} more. Type more to narrow it down.</p>}
              </div>
            );
          })}
        </div>

        <p role="status" className={clsx("px-4 text-sm", error ? "py-4 text-risk-700" : "text-slate-500", !error && hits.length === 0 && "py-4")}>
          {error ?? (!searchable ? "Type at least 2 letters." : hits.length > 0 ? <span className="sr-only">{hits.length} results</span> : ready ? `Nothing found for “${q}”.` : "Searching…")}
        </p>
      </div>
    </div>
  );
}
