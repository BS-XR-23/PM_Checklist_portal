import { INDEX_BAND_COLORS, indexBand } from "@/lib/colors";
import { HOURS_PER_MAN_DAY } from "@/lib/calculations";
import { factNumbers, numbersIn, sentenceKey, toSentences } from "@/lib/ai-text";
import { mentionsCurrency } from "@/lib/sprint-note-ai";

// "Explain these numbers": a plain-words reading of a sprint's SPI and
// Effort Index for the PM (plan section 8, item 6; internal only, nothing
// saved). Code works out every figure and picks what drives them (tasks
// not finished, tasks that took longer than estimated, finished tasks with
// no hours); the in-browser model only puts that into 3-5 sentences; code
// then drops any sentence with a number that isn't in the facts or that
// contradicts a figure's band. No competency multipliers or people go to
// the model. Pure and browser-safe — tested in sprint-cpi-ai.test.ts.

export type SprintCpiTask = { wbsNumber: string; title: string; storyPoints: number; pctComplete: number; hours: number | null };

export type SprintCpiInput = { sprintName: string; closed: boolean; pv: number; ev: number; av: number; tasks: SprintCpiTask[] };

type Band = (typeof INDEX_BAND_COLORS)[keyof typeof INDEX_BAND_COLORS]["label"];

export type SprintCpiFacts = {
  sprintName: string;
  closed: boolean;
  pv: number;
  ev: number;
  av: number;
  spi: number | null;
  effortIndex: number | null;
  spiBand: Band | null;
  effortBand: Band | null;
  tasks: { total: number; finished: number; finishedPoints: number; unfinished: number; unfinishedPoints: number; finishedNoHours: number };
  /** Biggest unfinished tasks by points: they earn nothing until 100% (0/100 rule). */
  unfinished: { label: string; points: number; pct: number }[];
  /** Tasks whose logged days (before competency adjustment) exceed their points by at least 20% and a quarter of a day. */
  overruns: { label: string; points: number; loggedDays: number }[];
};

export const MAX_LISTED = 5;

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const label = (t: SprintCpiTask) => `${t.wbsNumber ? `${t.wbsNumber} ` : ""}${t.title}`.trim();
// 0.4 days against 0.3 points is noise, not a reason.
const isOverrun = (days: number, points: number) => days >= points * 1.2 && days - points >= 0.25;
const band = (v: number | null): Band | null => (v === null ? null : INDEX_BAND_COLORS[indexBand(v)].label);

export function toSprintCpiFacts(d: SprintCpiInput): SprintCpiFacts {
  const spi = d.pv ? r2(d.ev / d.pv) : null;
  const effortIndex = d.av ? r2(d.ev / d.av) : null;
  const finished = d.tasks.filter((t) => t.pctComplete >= 1);
  const unfinished = d.tasks.filter((t) => t.pctComplete < 1);
  const sum = (list: SprintCpiTask[]) => r1(list.reduce((n, t) => n + t.storyPoints, 0));
  return {
    sprintName: d.sprintName,
    closed: d.closed,
    pv: r1(d.pv),
    ev: r1(d.ev),
    av: r1(d.av),
    spi,
    effortIndex,
    spiBand: band(spi),
    effortBand: band(effortIndex),
    tasks: {
      total: d.tasks.length,
      finished: finished.length,
      finishedPoints: sum(finished),
      unfinished: unfinished.length,
      unfinishedPoints: sum(unfinished),
      finishedNoHours: finished.filter((t) => t.hours === 0 && t.storyPoints > 0).length,
    },
    unfinished: [...unfinished]
      .filter((t) => t.storyPoints > 0)
      .sort((a, b) => b.storyPoints - a.storyPoints)
      .slice(0, MAX_LISTED)
      .map((t) => ({ label: label(t), points: r1(t.storyPoints), pct: Math.round(t.pctComplete * 100) })),
    overruns: d.tasks
      .filter((t) => t.hours !== null && t.storyPoints > 0 && isOverrun(t.hours / HOURS_PER_MAN_DAY, t.storyPoints))
      .sort((a, b) => (b.hours ?? 0) / HOURS_PER_MAN_DAY - b.storyPoints - ((a.hours ?? 0) / HOURS_PER_MAN_DAY - a.storyPoints))
      .slice(0, MAX_LISTED)
      .map((t) => ({ label: label(t), points: r1(t.storyPoints), loggedDays: r1((t.hours ?? 0) / HOURS_PER_MAN_DAY) })),
  };
}

/** Something to explain: the sprint has started and has planned or logged work. */
export const sprintCpiExplainable = (f: SprintCpiFacts) => f.spi !== null || f.effortIndex !== null;

export const SPRINT_CPI_PROMPT = [
  "You explain a sprint's schedule and effort figures to the project manager, in plain words. This is internal.",
  "Use only the facts given. Write 3 to 5 short sentences, as one paragraph:",
  "- What the SPI says about schedule, then what the Effort Index says about effort, using the band each is given.",
  "- The main reasons, taken from the task lists: big unfinished tasks earn nothing until they reach 100%; tasks that took longer than estimated; finished tasks with no hours logged make effort look better than it was.",
  "- One practical next step for the PM, for the period the facts name.",
  "Do not work out new numbers; copy any number exactly as given. Do not name or blame people. No money, headings, lists or markdown.",
  "Example facts:",
  "Sprint: Sprint 4 (closed)",
  "PV (planned value): 30 story points committed",
  "EV (earned value): 18 story points, from tasks at 100% only",
  "AV (actual value): 24 man-days logged, adjusted for each person's competency",
  "SPI = EV ÷ PV = 0.6 (Off Track; 1 or more is On Track, 0.85 to 1 is Watch)",
  "Effort Index = EV ÷ AV = 0.75 (Off Track; above 1 means less effort than estimated)",
  "Tasks: 10 committed; 6 finished (18 points); 4 not finished (12 points)",
  "Biggest unfinished tasks:",
  "- 3.1 Payment gateway: 8 points, 70% done",
  "Took longer than estimated (logged days before competency adjustment):",
  "- 2.4 Login with OTP: estimated 3 points, logged 6 days",
  "Next step is for: the next sprint",
  "Example answer:",
  "The SPI of 0.6 is Off Track: the sprint earned 18 of its 30 planned points, mostly because 3.1 Payment gateway is at 70% and earns nothing until it is finished. The Effort Index of 0.75 is also Off Track, so the work took more effort than estimated. 2.4 Login with OTP is the clearest case, with 6 days logged against an estimate of 3 points. Next sprint, finish the payment gateway first and re-estimate similar integration work.",
].join("\n");

/** The facts as the model reads them; also the reference for the number check in cleanSprintCpiNote. */
export function sprintCpiFactsText(f: SprintCpiFacts): string {
  const bandNote = (b: Band | null) => (b ? ` (${b}; 1 or more is On Track, 0.85 to 1 is Watch)` : "");
  const t = f.tasks;
  const lines = [
    `Sprint: ${f.sprintName} (${f.closed ? "closed" : "still running: EV counts only tasks already at 100%, so SPI rises as tasks finish"})`,
    `PV (planned value): ${f.pv} story points committed`,
    `EV (earned value): ${f.ev} story points, from tasks at 100% only`,
    `AV (actual value): ${f.av} man-days logged, adjusted for each person's competency`,
    f.spi === null ? "SPI: not available (nothing planned)" : `SPI = EV ÷ PV = ${f.spi}${bandNote(f.spiBand)}`,
    f.effortIndex === null
      ? "Effort Index: not available (no hours logged yet)"
      : `Effort Index = EV ÷ AV = ${f.effortIndex}${f.effortBand ? ` (${f.effortBand}; above 1 means less effort than estimated)` : ""}`,
    `Tasks: ${t.total} committed; ${t.finished} finished (${t.finishedPoints} points); ${t.unfinished} not finished (${t.unfinishedPoints} points)`,
  ];
  lines.push(`Next step is for: ${f.closed ? "the next sprint" : "the rest of this sprint"}`);
  if (t.finishedNoHours) lines.push(`Finished tasks with no hours logged: ${t.finishedNoHours}`);
  if (f.unfinished.length) lines.push("Biggest unfinished tasks:", ...f.unfinished.map((x) => `- ${x.label}: ${x.points} points, ${x.pct}% done`));
  if (f.overruns.length)
    lines.push(
      "Took longer than estimated (logged days before competency adjustment):",
      ...f.overruns.map((x) => `- ${x.label}: estimated ${x.points} points, logged ${x.loggedDays} days`)
    );
  return lines.join("\n");
}

export function sprintCpiMessages(f: SprintCpiFacts): { role: "system" | "user"; content: string }[] {
  return [
    { role: "system", content: SPRINT_CPI_PROMPT },
    { role: "user", content: `Facts:\n${sprintCpiFactsText(f)}` },
  ];
}

// A figure's topic, and words that say it's going well or badly.
const SPI_TOPIC = /\bSPI\b|\bschedule\b/i;
const EFFORT_TOPIC = /\beffort index\b|\bCPI\b|\beffort\b/i;
const GOOD = /\bon track\b|\bahead\b|\bhealthy\b|\bgood\b|\bstrong\b|\bbetter than (?:planned|estimated|expected)\b|\bless effort\b/i;
const BAD = /\boff track\b|\bbehind\b|\bpoor\b|\bweak\b|\bworse than (?:planned|estimated|expected)\b|\bmore effort\b|\bunder-?performing\b/i;
const LABEL = /^(?:sprint|pv|ev|av|spi|effort index|tasks|facts|answer|summary|explanation|next step is for)\s*:\s*/i;
// Talk of unfinished work when every task finished (a 3B model still said "complete the remaining tasks").
// "Took longer than estimated" when no task did.
const OVERRAN = /\btook longer\b|\blonger than (?:estimated|expected|planned)\b|\bover(?:ran|run)\b|\bmore (?:time|days) than (?:estimated|expected|planned)\b/i;
const UNFINISHED = /\b(?:remaining|unfinished|incomplete|outstanding) (?:\w+ )?tasks?\b|\bnot (?:yet )?(?:finished|completed)\b/i;

/** Says a figure is going well when its band is Off Track, or badly when it's On Track. */
function contradictsBand(s: string, f: SprintCpiFacts): boolean {
  const spi = SPI_TOPIC.test(s);
  const effort = EFFORT_TOPIC.test(s);
  if (spi === effort) return false; // neither, or both in one sentence: can't tell which word goes with which
  const b = spi ? f.spiBand : f.effortBand;
  return (b === "Off Track" && GOOD.test(s) && !BAD.test(s)) || (b === "On Track" && BAD.test(s) && !GOOD.test(s));
}

/**
 * The model's text, made safe to show: markdown and labels removed; any
 * sentence dropped if it has a number that isn't in the facts (rounding and
 * a ratio as a percentage are fine), contradicts a figure's band, names
 * a currency, talks of unfinished tasks when all finished, or of tasks
 * taking longer than estimated when none did; repeats removed; one paragraph, at most 1,200 characters.
 */
export function cleanSprintCpiNote(text: string, f: SprintCpiFacts): string {
  const known = factNumbers(sprintCpiFactsText(f));
  const seen = new Set<string>();
  const kept = toSentences(text, LABEL).filter((s) => {
    if (mentionsCurrency(s) || contradictsBand(s, f) || !numbersIn(s).every(known)) return false;
    if (f.tasks.unfinished === 0 && UNFINISHED.test(s)) return false;
    if (f.overruns.length === 0 && OVERRAN.test(s)) return false;
    const key = sentenceKey(s);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const out = kept.join(" ").replace(/\s+/g, " ").trim();
  return out.length > 1200 ? out.slice(0, 1200).replace(/\s+\S*$/, "") : out;
}

/** At least two sentences that still say something about schedule or effort; else the page retries once. */
export function looksLikeCpiNote(text: string): boolean {
  const sentences = toSentences(text);
  const words = text.split(/\s+/).filter(Boolean).length;
  return sentences.length >= 2 && words >= 20 && (SPI_TOPIC.test(text) || EFFORT_TOPIC.test(text));
}
