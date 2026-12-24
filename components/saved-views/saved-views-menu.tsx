"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { IconChevronDown, IconLayers, IconX } from "@/components/layout/icons";
import { MAX_VIEW_NAME, STANDARD_VIEWS, isForOneProject, isProjectList, openingView, sameViewState, type SavedViewItem, type SavedViewList, type ViewStates } from "@/lib/saved-views-core";
import { deleteView, saveView, setOpeningView } from "./actions";
import { confirmAction } from "@/components/ui/confirm-dialog";

const WIDTH = 300;
const FAILED = "That didn't work. Reload the page and try again.";

/**
 * "Views" next to a list's filters (roadmap P5.3): pick one of your saved
 * views, save the current filters as one, choose which one the list opens with.
 * The list owns the filters; this shows a view through onShow.
 */
export function SavedViewsMenu<L extends SavedViewList>({
  list,
  projectId,
  views,
  state,
  onShow,
  compact = false,
}: {
  list: L;
  projectId: string | null;
  views: SavedViewItem<L>[];
  /** The list's filters and sorting now. */
  state: ViewStates[L];
  onShow: (state: ViewStates[L]) => void;
  /** Smaller, for the toolbars with small controls. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<{ text: string; nameTaken?: boolean } | null>(null);
  const [pending, start] = useActionTransition();

  const opening = openingView(views);
  const standard = sameViewState(list, state, STANDARD_VIEWS[list]);
  // The view last picked, so changing a filter can offer to update it. A list
  // opened from a search result shows that result instead of its opening view.
  const [pickedId, setPickedId] = useState<string | null>(() => (opening && sameViewState(list, opening.state, state) ? opening.id : null));
  const exact = views.find((v) => v.id === pickedId && sameViewState(list, v.state, state)) ?? views.find((v) => sameViewState(list, v.state, state));
  const changed = !exact && !standard ? views.find((v) => v.id === pickedId) : undefined;

  // Placed under the button and kept there: it's outside the table's box, which would cut it off.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = buttonRef.current?.getBoundingClientRect();
      if (!r) return;
      const height = menuRef.current?.offsetHeight ?? 0;
      const below = r.bottom + 4;
      const top = below + height > window.innerHeight - 8 ? Math.max(8, r.top - 4 - height) : below;
      setAt({ top, left: Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8)) });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, views.length, error]);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.focus({ preventScroll: true });
    const outside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !buttonRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  function close() {
    setOpen(false);
    buttonRef.current?.focus({ preventScroll: true });
  }

  function show(view: SavedViewItem<L> | null) {
    setPickedId(view?.id ?? null);
    onShow(view?.state ?? STANDARD_VIEWS[list]);
    close();
  }

  const run = (work: () => Promise<void>) => {
    setError(null);
    start(async () => {
      try {
        await work();
      } catch {
        setError({ text: FAILED });
      }
    });
  };

  const save = (as: string, replace: boolean) =>
    run(async () => {
      const result = await saveView(list, projectId, { name: as, state, replace });
      if (!result.ok) return setError({ text: result.error, nameTaken: result.nameTaken });
      setPickedId(result.id);
      setName("");
    });

  const scopeNote = isProjectList(list) ? (isForOneProject(list, state) ? "Kept on this project only, because it picks a sprint or a person." : "Works on all your projects.") : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setError(null);
          setOpen((v) => !v);
        }}
        className={clsx(
          "inline-flex max-w-[220px] items-center gap-1.5 border bg-white text-xs",
          compact ? "rounded px-2 py-1" : "rounded-md px-2.5 py-2",
          exact || changed ? "border-brand-300 font-medium text-brand-700" : compact ? "border-slate-200 text-slate-600 hover:border-slate-300" : "border-slate-300 text-slate-600 hover:border-slate-400"
        )}
      >
        <IconLayers className="shrink-0" width={13} height={13} />
        <span className="truncate">{exact ? exact.name : changed ? `${changed.name} (changed)` : "Views"}</span>
        <IconChevronDown className="shrink-0" width={12} height={12} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="dialog"
            aria-label="Saved views"
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                close();
              }
            }}
            style={{ top: at?.top ?? 0, left: at?.left ?? 0, width: WIDTH, visibility: at ? "visible" : "hidden" }}
            className="fixed z-50 max-h-[70vh] overflow-y-auto rounded-lg border border-slate-200 bg-white text-sm shadow-lg outline-none"
          >
            <ul className="p-1.5">
              <li>
                <ViewButton current={standard} onClick={() => show(null)}>
                  Standard view
                </ViewButton>
              </li>
              {views.map((v) => (
                <li key={v.id} className="flex items-center">
                  <ViewButton current={v === exact} onClick={() => show(v)}>
                    {v.name}
                    {v.projectId && <span className="block text-[11px] font-normal text-slate-500">This project only</span>}
                  </ViewButton>
                  <button
                    type="button"
                    disabled={pending}
                    aria-pressed={v === opening}
                    title={v === opening ? "The list opens with this view. Click to stop." : "Open the list with this view"}
                    aria-label={`Open the list with "${v.name}"`}
                    onClick={() => run(() => setOpeningView(list, projectId, v.id, v !== opening))}
                    className={clsx("shrink-0 rounded px-1.5 py-1 text-base leading-none disabled:opacity-50", v === opening ? "text-warn-500" : "text-slate-400 hover:text-warn-500")}
                  >
                    {v === opening ? "★" : "☆"}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    aria-label={`Delete "${v.name}"`}
                    title="Delete"
                    onClick={() => {
                      void confirmAction(`Delete the view "${v.name}"?`).then((ok) => ok && run(() => deleteView(list, projectId, v.id)));
                    }}
                    className="shrink-0 rounded p-1.5 text-slate-400 hover:text-risk-600 disabled:opacity-50"
                  >
                    <IconX width={14} height={14} />
                  </button>
                </li>
              ))}
            </ul>

            <form
              className="space-y-2 border-t border-slate-100 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                save(name, false);
              }}
            >
              {changed && (
                <button type="button" disabled={pending} onClick={() => save(changed.name, true)} className="w-full rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-left text-xs font-medium text-brand-700 hover:border-brand-300 disabled:opacity-50">
                  Update &quot;{changed.name}&quot; with these filters
                </button>
              )}
              <label className="block text-xs text-slate-500" htmlFor={`view-name-${list}`}>
                Save these filters as a view
              </label>
              <div className="flex gap-2">
                <input
                  id={`view-name-${list}`}
                  type="text"
                  value={name}
                  maxLength={MAX_VIEW_NAME}
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(null);
                  }}
                  placeholder="Name"
                  className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
                <button type="submit" disabled={pending || !name.trim()} className="rounded-xl bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50">
                  Save
                </button>
              </div>
              {scopeNote && <p className="text-[11px] text-slate-500">{scopeNote}</p>}
              {error && (
                <p role="alert" className="text-xs text-risk-700">
                  {error.text}{" "}
                  {error.nameTaken && (
                    <button type="button" disabled={pending} onClick={() => save(name, true)} className="font-medium underline">
                      Replace it
                    </button>
                  )}
                </p>
              )}
            </form>
          </div>,
          document.body
        )}
    </>
  );
}

function ViewButton({ current, onClick, children }: { current: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-current={current || undefined} onClick={onClick} className={clsx("min-w-0 flex-1 break-words rounded-md px-2 py-1.5 text-left text-xs hover:bg-slate-100", current ? "font-semibold text-slate-900" : "text-slate-700", "w-full")}>
      {children}
    </button>
  );
}
