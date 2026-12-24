"use client";

import { useState } from "react";
import { MIN_TASKS, WORK_KIND_LABELS, daysRange, ratioText, typeBenchmark, type Benchmark, type Benchmarks, type WorkKind } from "@/lib/benchmarks-core";
import { PROJECT_TYPES, PROJECT_TYPE_LABELS, isProjectType } from "@/lib/schedule";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const label = (type: string | null) => (isProjectType(type) ? `${PROJECT_TYPE_LABELS[type]} projects` : "all projects");

/** How past estimates held up, for a deal that's being estimated (roadmap P5.7). Nothing here is saved. */
export function EstimateCheck({
  benchmarks: b,
  guessedType,
  client,
}: {
  benchmarks: Benchmarks;
  /** From the deal's technology, name and description; the reader can pick another. */
  guessedType: string | null;
  client: { name: string; benchmark: Benchmark; spi: number | null } | null;
}) {
  const [type, setType] = useState(guessedType ?? "");
  const [days, setDays] = useState("");
  const match = typeBenchmark(b, type || null);
  const spi = (type && b.spi[type]) || null;
  const estimate = Number(days);
  // Of this type when there's a record of it, so the list and the figure above it are about the same projects.
  const kinds = (
    match?.sameType
      ? Object.entries(b.byTypeAndKind).flatMap(([k, v]) => (k.startsWith(`${type}|`) ? [[k.slice(type.length + 1) as WorkKind, v] as const] : []))
      : (Object.entries(b.byKind) as [WorkKind, Benchmark][])
  )
    .slice()
    .sort(([a, x], [c, y]) => Number(a === "other") - Number(c === "other") || y.actualDays - x.actualDays);

  return (
    <section className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)]">
      <header className="border-b border-slate-100 px-5 py-3.5">
        <h2 className="text-base font-semibold text-slate-900">Estimate check</h2>
        <p className="text-xs text-slate-500">How long finished work really took against its estimate, on past projects.</p>
      </header>
      <div className="space-y-4 px-5 py-4">
        {match ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">Project type</span>
                <select value={type} onChange={(e) => setType(e.target.value)} className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm">
                  <option value="">Any type</option>
                  {PROJECT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {PROJECT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600">Your estimate (man-days)</span>
                <input type="number" min={0} step={1} value={days} onChange={(e) => setDays(e.target.value)} placeholder="e.g. 120" className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
              </label>
            </div>

            <div aria-live="polite" className="space-y-1">
              <p className="text-sm text-slate-800">
                Work on {match.sameType ? label(type) : "all projects"} took <strong>{ratioText(match.benchmark.ratio)}</strong>
                {spi && match.sameType ? (
                  <>
                    , and their sprints finished <strong>{Math.round(spi.spi * 100)}%</strong> of what they committed to
                  </>
                ) : null}
                .
              </p>
              {type && !match.sameType && <p className="text-xs text-warn-700">Too few finished tasks on {label(type)}, so this is every type together.</p>}
              {estimate > 0 && (
                <p className="text-sm text-slate-800">
                  At that rate, {plural(estimate, "man-day")} would take about <strong>{Math.round(estimate * match.benchmark.ratio)}</strong>.
                </p>
              )}
              <p className="text-xs text-slate-500">
                {plural(match.benchmark.tasks, "task")} on {plural(match.benchmark.projects, "project")}
                {match.benchmark.projects === 1 ? ": one project's habits, not a pattern yet" : ""}.
              </p>
            </div>

            {client && (
              <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">
                Past work for {client.name} took {ratioText(client.benchmark.ratio)} ({plural(client.benchmark.tasks, "task")} on {plural(client.benchmark.projects, "project")})
                {client.spi !== null ? `, SPI ${client.spi.toFixed(2)}` : ""}.
              </p>
            )}

            {kinds.length > 0 && (
              <details>
                <summary className="cursor-pointer text-xs font-medium text-brand-700">By kind of work{match.sameType ? "" : ", all project types"}</summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="py-1 pr-2 font-medium">Kind of work</th>
                        <th className="py-1 pr-2 text-right font-medium">Tasks</th>
                        <th className="py-1 pr-2 text-right font-medium">Days each</th>
                        <th className="py-1 text-right font-medium">Took</th>
                      </tr>
                    </thead>
                    <tbody>
                      {kinds.map(([kind, k]) => (
                        <tr key={kind} className="border-t border-slate-100">
                          <td className="py-1.5 pr-2 text-slate-700">{WORK_KIND_LABELS[kind]}</td>
                          <td className="py-1.5 pr-2 text-right tabular-nums text-slate-500">{k.tasks}</td>
                          <td className="whitespace-nowrap py-1.5 pr-2 text-right tabular-nums text-slate-700">{daysRange(k.days)}</td>
                          <td className="whitespace-nowrap py-1.5 text-right font-medium tabular-nums text-slate-900">{k.ratio}×</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">Kinds are read from the task titles. Days each: the middle half of the tasks. Took: actual ÷ estimated days.</p>
              </details>
            )}
          </>
        ) : null}
        <CoverageNote b={b} />
      </div>
    </section>
  );
}

const n = (count: number, one: string) => `${count.toLocaleString("en-US")} ${one}${count === 1 ? "" : "s"}`;

/** What the benchmarks rest on, and what they can't see. */
function CoverageNote({ b }: { b: Benchmarks }) {
  const gaps = [
    b.noHours > 0 ? `${n(b.noHours, "finished task")} ${b.noHours === 1 ? "has" : "have"} no hours logged` : null,
    b.leftOut > 0 ? `${n(b.leftOut, "task")} ${b.leftOut === 1 ? "is" : "are"} left out as a likely typing mistake (over ten times the estimate, or under a tenth)` : null,
  ].filter(Boolean);
  return (
    <p className="text-xs text-slate-500">
      {b.all ? `From ${n(b.measured, "finished task")} with logged hours, on ${n(b.all.projects, "project")}.` : `Not enough history yet: this needs ${MIN_TASKS} finished tasks with logged hours, and there ${b.measured === 1 ? "is" : "are"} ${b.measured}.`}
      {gaps.length > 0 && ` ${gaps.join("; ")}.`}
    </p>
  );
}
