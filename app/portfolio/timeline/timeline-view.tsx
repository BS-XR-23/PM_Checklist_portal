"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { SOLID_CARD } from "@/components/ui/dashboard";
import { formatDate, formatShortDate } from "@/lib/format";
import { RAG_COLORS, RAG_LABELS, type Rag } from "@/lib/rag";
import { RANGES, dateProblem, nextMark, plural, showsIn, sortProjects, windowFor, type Range, type SortBy, type TimelineProject } from "@/lib/portfolio-timeline-core";
import { TimelineChart } from "./timeline-chart";

const control = "min-h-9 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-slate-400";
const SORTS: { value: SortBy; label: string }[] = [
  { value: "end", label: "Ends soonest" },
  { value: "start", label: "Started first" },
  { value: "health", label: "Worst health" },
  { value: "name", label: "Name" },
];
const names = (values: (string | null)[]) => Array.from(new Set(values.filter((v): v is string => !!v))).sort((a, b) => a.localeCompare(b));

export function TimelineView({ projects, today }: { projects: TimelineProject[]; today: Date }) {
  const [search, setSearch] = useState("");
  const [pm, setPm] = useState("");
  const [client, setClient] = useState("");
  const [rag, setRag] = useState<Rag | "">("");
  const [sort, setSort] = useState<SortBy>("end");
  const [range, setRange] = useState<Range>(6);
  const [step, setStep] = useState(0);
  const [table, setTable] = useState(false);

  const pms = useMemo(() => names(projects.map((p) => p.pmName)), [projects]);
  const clients = useMemo(() => names(projects.map((p) => p.client)), [projects]);

  const q = search.trim().toLowerCase();
  const matching = sortProjects(
    projects.filter((p) => (!pm || p.pmName === pm) && (!client || p.client === client) && (!rag || p.rag === rag) && (!q || [p.name, p.client, p.pmName].some((v) => v?.toLowerCase().includes(q)))),
    sort
  );
  const w = windowFor(range, step, today);
  const inView = matching.filter((p) => showsIn(p, w));
  const undated = matching.filter((p) => !p.start);
  // An undated project with a milestone in view is on the chart, so it isn't "outside these dates".
  const outside = matching.filter((p) => p.start && !inView.includes(p)).length;
  const problems = matching.filter((p) => dateProblem(p, today)).length;
  const late = matching.reduce((n, p) => n + p.marks.filter((m) => m.state === "late").length, 0);
  const filtered = !!(q || pm || client || rag);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search project, client or PM" aria-label="Search projects" className={clsx(control, "w-56")} />
        <Select label="PM" value={pm} onChange={setPm} options={pms} any="Any PM" />
        <Select label="Client" value={client} onChange={setClient} options={clients} any="Any client" />
        <select aria-label="Health" value={rag} onChange={(e) => setRag(e.target.value as Rag | "")} className={control}>
          <option value="">Any health</option>
          {(["RED", "AMBER", "GREEN", "NONE"] as const).map((r) => (
            <option key={r} value={r}>
              {RAG_LABELS[r]}
            </option>
          ))}
        </select>
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as SortBy)} className={control}>
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <div role="group" aria-label="View" className="ml-auto inline-flex rounded-full border border-slate-200 bg-white p-0.5 text-xs font-semibold">
          {[false, true].map((t) => (
            <button key={String(t)} type="button" aria-pressed={table === t} onClick={() => setTable(t)} className={clsx("rounded-full px-3.5 py-1.5", table === t ? "bg-brand-600 text-white" : "text-slate-600 hover:text-slate-900")}>
              {t ? "Table" : "Chart"}
            </button>
          ))}
        </div>
      </div>

      <p className="text-sm text-slate-700" aria-live="polite">
        <strong>{plural(matching.length, "active project")}</strong>
        {problems > 0 && (
          <>
            , <strong>{problems}</strong> past {problems === 1 ? "its" : "their"} end date
          </>
        )}
        {late > 0 && (
          <>
            , <strong>{late}</strong> late {late === 1 ? "milestone or release" : "milestones and releases"}
          </>
        )}
        .
      </p>

      {matching.length === 0 ? (
        <p className={clsx(SOLID_CARD, "p-6 text-sm text-slate-500")}>{filtered ? "No active project matches these filters." : "No active projects yet."}</p>
      ) : table ? (
        <TimelineTable projects={matching} today={today} />
      ) : (
        <section className={SOLID_CARD} aria-label="Timeline">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
            <button type="button" className={control} onClick={() => setStep(step - 1)} aria-label="Earlier">
              ←
            </button>
            <button type="button" className={control} onClick={() => setStep(0)} disabled={step === 0}>
              Today
            </button>
            <button type="button" className={control} onClick={() => setStep(step + 1)} aria-label="Later">
              →
            </button>
            <span className="text-sm font-medium text-slate-800">
              {monthYear(w.from)} to {monthYear(new Date(w.to.getTime() - 1))}
            </span>
            <select
              aria-label="Months shown"
              value={range}
              onChange={(e) => {
                setRange(Number(e.target.value) as Range);
                setStep(0);
              }}
              className={clsx(control, "ml-auto")}
            >
              {RANGES.map((r) => (
                <option key={r} value={r}>
                  {r} months
                </option>
              ))}
            </select>
          </div>
          {inView.length ? <TimelineChart projects={inView} window={w} today={today} /> : <p className="p-6 text-sm text-slate-500">Nothing falls in these months.</p>}
          {outside > 0 && <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">{plural(outside, "more project")} outside these months. Move the dates, or open the table to see every one.</p>}
        </section>
      )}

      {undated.length > 0 && !table && (
        <p className="rounded-xl border border-warn-200 bg-warn-50/90 px-4 py-3 text-xs text-warn-900">
          <strong>No bar yet:</strong> set a start and an end date in Setup.{" "}
          {undated.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              <Link href={`/projects/${p.id}/setup`} prefetch={false} className="font-medium underline-offset-2 hover:underline">
                {p.name}
              </Link>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

const monthYear = (d: Date) => d.toLocaleDateString("en-US", { month: "short", year: "numeric" });

function Select({ label, value, onChange, options, any }: { label: string; value: string; onChange: (v: string) => void; options: string[]; any: string }) {
  if (options.length < 2) return null;
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={clsx(control, "max-w-[11rem]")}>
      <option value="">{any}</option>
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  );
}

/** The same facts as text: every project, whatever months the chart shows. */
function TimelineTable({ projects, today }: { projects: TimelineProject[]; today: Date }) {
  const next = (p: TimelineProject, kind: "milestone" | "release") => {
    const m = nextMark(p, kind);
    return m ? (
      <>
        {m.name}
        <span className={clsx("block whitespace-nowrap", m.state === "late" ? "font-medium text-risk-700" : "text-slate-500")}>
          {formatDate(m.date)}
          {m.state === "late" && ", late"}
        </span>
      </>
    ) : (
      <span className="text-slate-400">None</span>
    );
  };
  return (
    <div className={clsx(SOLID_CARD, "overflow-x-auto")}>
      <table className="w-full min-w-[52rem] text-xs text-slate-700">
        <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            {["Project", "PM", "Health", "Start", "End", "Next milestone", "Next release"].map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {projects.map((p) => {
            const problem = dateProblem(p, today);
            return (
              <tr key={p.id} className="align-top">
                <td className="px-3 py-2">
                  <Link href={`/projects/${p.id}/dashboard`} prefetch={false} className="font-medium text-slate-900 hover:underline">
                    {p.name}
                  </Link>
                  {p.client && <span className="block text-slate-500">{p.client}</span>}
                </td>
                <td className="px-3 py-2">{p.pmName ?? "No PM"}</td>
                <td className="px-3 py-2">
                  <span className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: RAG_COLORS[p.rag].bg, color: RAG_COLORS[p.rag].text }} title={p.healthReasons.join("; ") || undefined}>
                    {RAG_LABELS[p.rag]}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2">
                  {p.start ? formatDate(p.start) : <span className="text-slate-400">Not set</span>}
                  {p.startWorkedOut && <span className="block text-slate-500">worked out</span>}
                </td>
                <td className="px-3 py-2">
                  <span className="whitespace-nowrap">{p.end ? formatDate(p.end) : <span className="text-slate-400">Not set</span>}</span>
                  {problem && <span className="block text-risk-700">{problem}</span>}
                  {p.runsTo && <span className="block text-slate-500">last milestone {formatShortDate(p.runsTo)}</span>}
                </td>
                <td className="px-3 py-2">{next(p, "milestone")}</td>
                <td className="px-3 py-2">{next(p, "release")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
