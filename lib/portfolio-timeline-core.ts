// The Portfolio's timeline (roadmap P3.8): every active project's dates on
// one axis, with its milestones and releases. Pure — tested in
// portfolio-timeline-core.test.ts; app/portfolio/timeline loads the projects.
//
// Dates mean what they mean elsewhere: a milestone's is its actual date, else
// its forecast, else its plan (lib/milestones.ts).
import { isMilestoneDone, milestoneDueDate, summarizeMilestones, type MilestoneLike } from "@/lib/milestones";
import type { Rag } from "@/lib/rag";

export type MarkState = "done" | "open" | "late";
export type Mark = { id: string; kind: "milestone" | "release"; name: string; date: Date; state: MarkState; /** "Planned 3 Mar, now 12 days later" */ note: string | null };

export type TimelineProject = {
  id: string;
  name: string;
  client: string | null;
  pmName: string | null;
  rag: Rag;
  healthReasons: string[];
  /** Null when there's nothing to draw a bar from. */
  start: Date | null;
  end: Date | null;
  /** The start isn't in Setup: worked out from the first sprint or milestone. */
  startWorkedOut: boolean;
  /** The last milestone falls after Setup's end date: the bar runs on to here. */
  runsTo: Date | null;
  marks: Mark[];
};

export type TimelineInput = {
  id: string;
  name: string;
  client: string | null;
  pmName: string | null;
  rag: Rag;
  healthReasons: string[];
  startDate: Date | null;
  endDate: Date | null;
  sprints: { startDate: Date }[];
  milestones: MilestoneLike[];
  releases: { id: string; version: string; name: string; releaseDate: Date | null; deploymentStatus: string }[];
};

const DAY_MS = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export const daysBetween = (from: Date, to: Date) => Math.round((midnight(to) - midnight(from)) / DAY_MS);
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const earliest = (dates: (Date | null)[]) => dates.reduce<Date | null>((min, d) => (d && (!min || d < min) ? d : min), null);

export function toTimelineProject(p: TimelineInput, today: Date): TimelineProject {
  const marks: Mark[] = [];
  for (const m of p.milestones) {
    if (m.status === "NOT_APPLICABLE") continue;
    const done = isMilestoneDone(m);
    const due = milestoneDueDate(m);
    const date = (done && m.actualDate) || due;
    if (!date) continue;
    const slip = m.plannedDate ? daysBetween(m.plannedDate, date) : 0;
    marks.push({ id: m.id, kind: "milestone", name: m.name, date, state: done ? "done" : daysBetween(today, date) < 0 ? "late" : "open", note: slip > 0 ? `${plural(slip, "day")} after plan` : null });
  }
  for (const r of p.releases) {
    if (!r.releaseDate) continue;
    const settled = r.deploymentStatus === "Deployed";
    // A failed or rolled-back release still has to go out, so it isn't done.
    const failed = r.deploymentStatus === "Failed" || r.deploymentStatus === "Rolled Back";
    marks.push({ id: r.id, kind: "release", name: `${r.version} ${r.name}`.trim(), date: r.releaseDate, state: settled ? "done" : failed || daysBetween(today, r.releaseDate) < 0 ? "late" : "open", note: r.deploymentStatus });
  }
  marks.sort((a, b) => a.date.getTime() - b.date.getTime());

  const last = summarizeMilestones(p.milestones, 0, today).plannedEnd;
  const end = p.endDate ?? last;
  const guess = earliest([...p.sprints.map((s) => s.startDate), ...p.milestones.filter((m) => m.status !== "NOT_APPLICABLE").map((m) => m.plannedDate ?? m.actualDate)]);
  const start = p.startDate ?? guess;
  // A worked-out start on the end date is one milestone standing for both: no bar.
  const drawable = !!start && !!end && (p.startDate ? start <= end : daysBetween(start, end) > 0);
  return {
    id: p.id, name: p.name, client: p.client, pmName: p.pmName, rag: p.rag, healthReasons: p.healthReasons,
    start: drawable ? start : null,
    end: drawable ? end : null,
    startWorkedOut: drawable && !p.startDate,
    runsTo: drawable && p.endDate && last && daysBetween(p.endDate, last) > 0 ? last : null,
    marks,
  };
}

/** What's wrong with the project's dates, in words; null when nothing is. */
export function dateProblem(p: TimelineProject, today: Date): string | null {
  if (!p.start || !p.end) return null;
  if (p.runsTo) return `Runs ${plural(daysBetween(p.end, p.runsTo), "day")} past its end date`;
  const over = daysBetween(p.end, today);
  return over > 0 ? `Still active ${plural(over, "day")} after its end date` : null;
}

// --- The visible dates -----------------------------------------------------

export const RANGES = [3, 6, 12] as const;
export type Range = (typeof RANGES)[number];
export type Window = { from: Date; to: Date };

/**
 * Whole months, `to` exclusive. It starts a month back (so what just slipped
 * shows) and moves by `step` pages, each keeping a month in common.
 */
export function windowFor(range: Range, step: number, today: Date): Window {
  const first = today.getMonth() - 1 + step * (range - 1);
  return { from: new Date(today.getFullYear(), first, 1), to: new Date(today.getFullYear(), first + range, 1) };
}

export function monthsIn(w: Window): Date[] {
  const out: Date[] = [];
  for (let m = w.from; m < w.to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) out.push(m);
  return out;
}

/** Where a date sits, 0 to 100. Outside the window it's below 0 or above 100. */
export const position = (d: Date, w: Window) => ((midnight(d) - w.from.getTime()) / (w.to.getTime() - w.from.getTime())) * 100;

/** A bar from the start of its first day to the end of its last, cut at the window's edges; null outside it. */
export function barIn(start: Date, end: Date, w: Window): { left: number; width: number } | null {
  const left = Math.max(0, position(start, w));
  const right = Math.min(100, position(new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1), w));
  return right > left ? { left, width: right - left } : null;
}

const inWindow = (d: Date, w: Window) => d >= w.from && d < w.to;
/** Anything of this project falls in the window. */
export const showsIn = (p: TimelineProject, w: Window) => (!!p.start && !!p.end && !!barIn(p.start, p.runsTo ?? p.end, w)) || p.marks.some((m) => inWindow(m.date, w));

export type MarkGroup = { left: number; marks: Mark[]; state: MarkState };
const WORST: Record<MarkState, number> = { late: 2, open: 1, done: 0 };

/** Marks of one kind too close to tell apart become one with a count, in its worst state. */
export function groupMarks(marks: Mark[], kind: Mark["kind"], w: Window, minGap: number): MarkGroup[] {
  const groups: MarkGroup[] = [];
  for (const m of marks) {
    if (m.kind !== kind || !inWindow(m.date, w)) continue;
    const left = position(m.date, w);
    const g = groups[groups.length - 1];
    if (g && left - g.left < minGap) {
      g.marks.push(m);
      if (WORST[m.state] > WORST[g.state]) g.state = m.state;
    } else groups.push({ left, marks: [m], state: m.state });
  }
  return groups;
}

// --- The list --------------------------------------------------------------

export type SortBy = "end" | "health" | "start" | "name";
const RAG_RANK: Record<Rag, number> = { RED: 0, AMBER: 1, GREEN: 2, NONE: 3 };
const time = (d: Date | null) => d?.getTime() ?? Infinity;

export function sortProjects(list: TimelineProject[], by: SortBy): TimelineProject[] {
  const end = (p: TimelineProject) => time(p.runsTo ?? p.end);
  const cmp = (a: TimelineProject, b: TimelineProject) =>
    by === "end" ? end(a) - end(b) : by === "start" ? time(a.start) - time(b.start) : by === "health" ? RAG_RANK[a.rag] - RAG_RANK[b.rag] : 0;
  // Infinity - Infinity is NaN, which falls through to the name.
  return [...list].sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
}

/** The next one still to come or already late, for the table view. */
export const nextMark = (p: TimelineProject, kind: Mark["kind"]) => p.marks.find((m) => m.kind === kind && m.state !== "done") ?? null;
