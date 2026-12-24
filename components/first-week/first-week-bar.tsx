import Link from "next/link";
import clsx from "clsx";
import type { FirstWeek, FirstWeekStepId } from "@/lib/first-week-core";
import { setFirstWeekHidden } from "./actions";

function HideButton({ projectId, hide }: { projectId: string; hide: boolean }) {
  return (
    <form action={setFirstWeekHidden.bind(null, projectId, hide)}>
      <button type="submit" className="text-xs font-medium text-slate-500 hover:text-slate-800">
        {hide ? "Hide" : "Show the first-week steps"}
      </button>
    </form>
  );
}

/**
 * The first-week steps of a new project (lib/first-week.ts): on the Dashboard
 * as an overview, and on each step's own page (`current`) with what's left
 * there and the way to the next step. The work itself happens on those pages.
 */
export function FirstWeekBar({ projectId, firstWeek, current }: { projectId: string; firstWeek: { week: FirstWeek; hidden: boolean } | null; current?: FirstWeekStepId }) {
  if (!firstWeek) return null;
  const { week, hidden } = firstWeek;
  const base = `/projects/${projectId}`;

  if (hidden) {
    // Setup is where someone who hid them can bring them back.
    return current === "setup" && !week.done ? (
      <div className="flex justify-end">
        <HideButton projectId={projectId} hide={false} />
      </div>
    ) : null;
  }
  if (week.done) {
    return current ? (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-good-200 bg-good-50/90 px-4 py-2.5 text-sm text-good-900">
        <span>
          <span className="font-semibold">First-week steps done.</span> Setup, team, milestones and the core of the PM Plan are in place.
        </span>
        <HideButton projectId={projectId} hide />
      </div>
    ) : null;
  }

  const index = current ? week.steps.findIndex((s) => s.id === current) : -1;
  const here = index >= 0 ? week.steps[index] : null;
  const previous = index > 0 ? week.steps[index - 1] : null;
  const following = index >= 0 ? week.steps[index + 1] ?? null : null;

  return (
    <section aria-label="First-week steps" className="space-y-3 rounded-2xl border border-brand-100 bg-white/90 p-5 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900">
          First week: {week.stepsDone} of {week.steps.length} steps done
        </h2>
        <HideButton projectId={projectId} hide />
      </div>
      <div
        role="progressbar"
        aria-label="First-week progress"
        aria-valuenow={week.pct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-2 overflow-hidden rounded-full bg-slate-100"
      >
        <div className="h-full rounded-full bg-brand-600" style={{ width: `${week.pct}%` }} />
      </div>

      <ol className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {week.steps.map((s, i) => (
          <li key={s.id}>
            <Link
              href={`${base}${s.href}`}
              prefetch={false}
              aria-current={s.id === current ? "step" : undefined}
              className={clsx(
                "flex h-full items-start gap-2 rounded-xl border bg-white px-3 py-2",
                s.id === current ? "border-brand-300 bg-brand-50/60" : "border-slate-200 hover:border-slate-300"
              )}
            >
              <span
                className={clsx(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                  s.done ? "bg-good-600 text-white" : "bg-slate-100 text-slate-600"
                )}
                aria-hidden
              >
                {s.done ? "✓" : i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-slate-800">{s.title}</span>
                <span className="block text-xs text-slate-500">{s.done ? "Done" : `${s.parts.length - s.left.length} of ${s.parts.length} done`}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>

      {here ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <WhatsLeft left={here.left} done={`${here.title} is done.`} />
          <div className="flex items-center gap-3">
            {previous && (
              <Link href={`${base}${previous.href}`} prefetch={false} className="text-sm font-medium text-slate-600 hover:text-slate-900">
                Back
              </Link>
            )}
            <Link
              href={`${base}${following ? following.href : "/dashboard"}`}
              prefetch={false}
              className={clsx(
                "rounded-xl px-4 py-2 text-sm font-semibold",
                here.done ? "bg-brand-600 text-white hover:bg-brand-700" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              )}
            >
              {following ? `Next: ${following.title}` : "Back to the Dashboard"}
            </Link>
          </div>
        </div>
      ) : (
        week.next && (
          <div className="flex flex-wrap items-end justify-between gap-3">
            <WhatsLeft left={week.next.left} done="" />
            <Link href={`${base}${week.next.href}`} prefetch={false} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(37,99,235,0.28)] hover:bg-brand-700">
              {week.pct === 0 ? "Start with" : "Continue with"} {week.next.title}
            </Link>
          </div>
        )
      )}
    </section>
  );
}

function WhatsLeft({ left, done }: { left: string[]; done: string }) {
  if (left.length === 0) return <p className="text-sm text-good-700">{done}</p>;
  return (
    <ul className="list-inside list-disc space-y-0.5 text-sm text-slate-600">
      {left.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}
