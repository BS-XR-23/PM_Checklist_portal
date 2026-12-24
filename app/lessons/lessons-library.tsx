"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { LESSON_TAGS, LESSON_TAG_LABELS, matchesLesson, type LessonFilter } from "@/lib/lessons-core";
import { PROJECT_TYPES, PROJECT_TYPE_LABELS, isProjectType } from "@/lib/schedule";
import { formatDate } from "@/lib/format";
import { LessonTags } from "@/components/lessons/lesson-tags";

export type LibraryLesson = {
  id: string;
  text: string;
  tags: string[];
  date: string;
  projectName: string;
  projectType: string | null;
  technology: string | null;
  clientName: string | null;
  href: string | null;
};

const PAGE = 50;
const field = "rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";

export function LessonsLibrary({ lessons, initial }: { lessons: LibraryLesson[]; initial: LessonFilter }) {
  const [filter, setFilter] = useState<LessonFilter>(initial);
  const [limit, setLimit] = useState(PAGE);
  const set = (patch: Partial<LessonFilter>) => {
    setFilter((f) => ({ ...f, ...patch }));
    setLimit(PAGE);
  };
  const shown = useMemo(() => lessons.filter((l) => matchesLesson(l, filter)), [lessons, filter]);
  const untagged = lessons.some((l) => l.tags.length === 0);

  if (lessons.length === 0) {
    return (
      <div className="rounded-2xl border border-white bg-white/85 px-4 py-8 text-center text-sm text-slate-500 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur">
        <p className="text-sm font-medium text-slate-700">No lessons yet</p>
        <p className="mt-1 text-xs text-slate-500">They appear here as soon as a project&apos;s PM adds one on Reports → Closing.</p>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-wrap gap-2" role="search">
        <input
          type="search"
          aria-label="Search lessons"
          value={filter.q}
          onChange={(e) => set({ q: e.target.value })}
          placeholder="Search the text, project or technology"
          className={`${field} min-w-0 flex-1 basis-64`}
        />
        <select aria-label="Tag" value={filter.tag} onChange={(e) => set({ tag: e.target.value })} className={field}>
          <option value="">All tags</option>
          {LESSON_TAGS.map((t) => (
            <option key={t} value={t}>
              {LESSON_TAG_LABELS[t]}
            </option>
          ))}
          {(untagged || filter.tag === "NONE") && <option value="NONE">No tag yet</option>}
        </select>
        <select aria-label="Project type" value={filter.type} onChange={(e) => set({ type: e.target.value })} className={field}>
          <option value="">All project types</option>
          {PROJECT_TYPES.map((t) => (
            <option key={t} value={t}>
              {PROJECT_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      <p className="text-xs text-slate-500" aria-live="polite">
        {shown.length === lessons.length ? `${lessons.length} lesson${lessons.length === 1 ? "" : "s"}` : `${shown.length} of ${lessons.length} lessons`}
      </p>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-white bg-white/85 px-4 py-8 text-center text-sm text-slate-500 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur">
          Nothing matches.{" "}
          <button type="button" onClick={() => set({ q: "", tag: "", type: "" })} className="font-medium text-brand-700 hover:underline">
            Clear the filters
          </button>
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)]">
          {shown.slice(0, limit).map((l) => (
            <li key={l.id} className="space-y-1.5 px-4 py-3">
              <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{l.text}</p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                <LessonTags tags={l.tags} />
                {l.href ? (
                  <Link href={l.href} prefetch={false} className="font-medium text-brand-700 hover:underline">
                    {l.projectName}
                  </Link>
                ) : (
                  <span className="font-medium text-slate-700">{l.projectName}</span>
                )}
                <span>
                  {[l.clientName, isProjectType(l.projectType) ? PROJECT_TYPE_LABELS[l.projectType] : null, l.technology, formatDate(l.date)].filter(Boolean).join(" · ")}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {shown.length > limit && (
        <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="text-sm font-medium text-brand-700 hover:underline">
          Show {Math.min(PAGE, shown.length - limit)} more
        </button>
      )}
    </>
  );
}
