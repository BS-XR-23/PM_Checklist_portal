"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { formatDate, formatShortDate } from "@/lib/format";
import { RAG_COLORS, RAG_LABELS } from "@/lib/rag";
import { barIn, dateProblem, groupMarks, monthsIn, position, type Mark, type MarkGroup, type MarkState, type TimelineProject, type Window } from "@/lib/portfolio-timeline-core";

// Marks are 16px wide and the plot is never under 640px, so 2.6% keeps two apart.
const MIN_GAP = 2.6;
// The details panel's tallest: max-h-60 plus its padding. With less below, it opens above.
const PANEL_ROOM = 248;
const OVERRUN = "repeating-linear-gradient(135deg, #FDA4AF 0 4px, #FFE4E6 4px 8px)";
const STATE_TEXT: Record<MarkState, string> = { done: "Done", open: "To come", late: "Late" };

/** One row per project: a bar for its dates, milestones above it and releases below. */
export function TimelineChart({ projects, window: w, today }: { projects: TimelineProject[]; window: Window; today: Date }) {
  const months = monthsIn(w);
  const now = position(today, w);
  const showNow = now >= 0 && now <= 100;
  const grid = (
    <>
      {months.map((m, i) => i > 0 && <span key={+m} className="absolute inset-y-0 w-px bg-slate-100" style={{ left: `${position(m, w)}%` }} />)}
      {showNow && <span className="absolute inset-y-0 w-0.5 bg-brand-600/60" style={{ left: `${now}%` }} />}
    </>
  );
  return (
    <div>
      <div className="overflow-x-auto">
        <div className="min-w-[49rem] sm:min-w-[56rem]">
          <div className="flex border-b border-slate-100 text-[11px] text-slate-500">
            <div className="sticky left-0 z-20 w-36 shrink-0 bg-white sm:w-60" />
            <div className="relative h-9 min-w-0 flex-1">
              {months.map((m, i) => (
                <span key={+m} className="absolute top-1 pl-1" style={{ left: `${position(m, w)}%` }}>
                  {m.toLocaleDateString("en-US", i === 0 || m.getMonth() === 0 ? { month: "short", year: "numeric" } : { month: "short" })}
                </span>
              ))}
              {showNow && (
                <span className="absolute bottom-0 -translate-x-1/2 rounded-t bg-brand-600 px-1 text-[10px] font-medium leading-4 text-white" style={{ left: `${now}%` }}>
                  Today
                </span>
              )}
            </div>
          </div>
          <ul className="divide-y divide-slate-100">
            {projects.map((p) => {
              const problem = dateProblem(p, today);
              const bar = p.start && p.end ? barIn(p.start, p.end, w) : null;
              const over = p.end && p.runsTo ? barIn(new Date(p.end.getFullYear(), p.end.getMonth(), p.end.getDate() + 1), p.runsTo, w) : null;
              return (
                <li key={p.id} className="flex">
                  <div className="sticky left-0 z-20 w-36 shrink-0 border-r border-slate-100 bg-white px-3 py-2 sm:w-60 sm:px-4">
                    <Link href={`/projects/${p.id}/dashboard`} prefetch={false} className="block truncate text-sm font-medium text-slate-900 hover:underline" title={p.name}>
                      {p.name}
                    </Link>
                    <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                      <span className="rounded-full px-1.5 font-medium" style={{ backgroundColor: RAG_COLORS[p.rag].bg, color: RAG_COLORS[p.rag].text }} title={p.healthReasons.join("; ") || undefined}>
                        {RAG_LABELS[p.rag]}
                      </span>
                      <span className="truncate">{p.pmName ?? "No PM"}</span>
                    </p>
                    <p className="text-[11px] text-slate-500">{p.start && p.end ? `${formatShortDate(p.start)} to ${formatShortDate(p.end)}` : "Check the dates in Setup"}</p>
                    {problem && <p className="text-[11px] font-medium text-risk-700">{problem}</p>}
                  </div>
                  <div className="relative min-h-[4rem] min-w-0 flex-1">
                    {grid}
                    <div className="absolute inset-x-0 top-1/2 h-0">
                      {bar && <span className="absolute -top-1.5 h-3 rounded bg-slate-300" style={{ left: `${bar.left}%`, width: `${bar.width}%` }} />}
                      {over && <span className="absolute -top-1.5 h-3 rounded-r" style={{ left: `${over.left}%`, width: `${over.width}%`, background: OVERRUN }} />}
                      {(["milestone", "release"] as const).map((kind) => groupMarks(p.marks, kind, w, MIN_GAP).map((g) => <MarkButton key={`${kind}${g.marks[0].id}`} group={g} project={p} />))}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <Legend />
    </div>
  );
}

const SHAPE: Record<MarkState, string> = { done: "bg-slate-600 border-slate-600 text-white", open: "bg-white border-slate-600 text-slate-700", late: "bg-risk-600 border-risk-600 text-white" };

function Shape({ kind, state, count = 1 }: { kind: Mark["kind"]; state: MarkState; count?: number }) {
  return (
    <span className="relative flex h-4 w-4 items-center justify-center">
      <span className={clsx("absolute border-2 ring-2 ring-white", kind === "milestone" ? "inset-0.5 rotate-45 rounded-[2px]" : "inset-0.5 rounded-full", SHAPE[state])} />
      <span className={clsx("relative text-[9px] font-bold leading-none", state === "open" ? "text-slate-700" : "text-white")}>{count > 1 ? count : state === "late" ? "!" : ""}</span>
    </span>
  );
}

/** A mark, or several too close to tell apart. Hover, focus or tap lists them with links. */
function MarkButton({ group, project }: { group: MarkGroup; project: TimelineProject }) {
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const kind = group.marks[0].kind;
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const open = (el: Element) => {
    clearTimeout(closing.current);
    const r = el.getBoundingClientRect();
    // Fixed, so the scrolling chart can't cut it off; kept inside the screen.
    const left = Math.min(Math.max(8, r.left + r.width / 2 - 128), document.documentElement.clientWidth - 264);
    const below = window.innerHeight - r.bottom;
    setAt(below < PANEL_ROOM && r.top > below ? { left, bottom: below + r.height } : { left, top: r.bottom });
  };
  useEffect(() => () => clearTimeout(closing.current), []);
  useEffect(() => {
    if (!at) return;
    const close = (e: Event) => {
      if (!(e instanceof KeyboardEvent) || e.key === "Escape") setAt(null);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("scroll", close, true);
    };
  }, [at]);
  const label = group.marks.length === 1 ? `${kind} ${group.marks[0].name}, ${formatDate(group.marks[0].date)}, ${STATE_TEXT[group.state]}` : `${group.marks.length} ${kind}s from ${formatDate(group.marks[0].date)}`;
  return (
    // No transform here: it would move the fixed panel with it.
    <span
      className={clsx("absolute z-10 -ml-3 hover:z-30 focus-within:z-30", kind === "milestone" ? "-top-7" : "top-1")}
      style={{ left: `${group.left}%` }}
      onMouseEnter={(e) => open(e.currentTarget)}
      // A moment's grace: moving to the panel's link can cross a corner outside both.
      onMouseLeave={() => (closing.current = setTimeout(() => setAt(null), 200))}
      onFocus={(e) => open(e.currentTarget)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setAt(null)}
    >
      <button type="button" aria-label={`${project.name}: ${label}`} aria-expanded={!!at} onClick={(e) => open(e.currentTarget)} className="flex h-6 w-6 items-center justify-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600">
        <Shape kind={kind} state={group.state} count={group.marks.length} />
      </button>
      {at && (
        <span className="fixed z-50 block w-64 py-1" style={at}>
          <span className="block max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg">
            <span className="block font-semibold text-slate-900">{project.name}</span>
            {group.marks.map((m) => (
              <span key={m.id} className="mt-1.5 block">
                <span className="block break-words text-slate-800">{m.name}</span>
                <span className={clsx("block", m.state === "late" ? "font-medium text-risk-700" : "text-slate-500")}>
                  {formatDate(m.date)}, {STATE_TEXT[m.state].toLowerCase()}
                  {m.note && ` (${m.note})`}
                </span>
              </span>
            ))}
            <Link href={`/projects/${project.id}/${kind === "milestone" ? "milestones" : "delivery/releases"}`} prefetch={false} className="mt-2 block font-medium text-brand-700 hover:underline">
              Open {kind}s
            </Link>
          </span>
        </span>
      )}
    </span>
  );
}

function Legend() {
  const item = "inline-flex items-center gap-1.5";
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 px-4 py-2.5 text-xs text-slate-600">
      <span className={item}>
        <span className="h-3 w-6 rounded bg-slate-300" /> Start to end date
      </span>
      <span className={item}>
        <span className="h-3 w-6 rounded" style={{ background: OVERRUN }} /> Milestones past the end date
      </span>
      <span className={item}>
        <Shape kind="milestone" state="open" /> Milestone
      </span>
      <span className={item}>
        <Shape kind="release" state="open" /> Release
      </span>
      <span className={item}>
        <Shape kind="milestone" state="done" />
        <Shape kind="release" state="done" /> Done
      </span>
      <span className={item}>
        <Shape kind="milestone" state="late" />
        <Shape kind="release" state="late" /> Late
      </span>
      <span className="text-slate-500">A number means that many close together.</span>
    </div>
  );
}
