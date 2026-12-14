import { z } from "zod";
import { compareWbsNumbers, normalizeTaskTitle } from "@/lib/format";
import { DEFAULT_SIZE_DAYS, type Size, type SizeDays } from "@/lib/srs-wbs";

// "Check WBS impact" on a change request (plan section 8, item 9): which of
// the project's WBS items a new requirement touches, and what new work it
// needs, each sized S/M/L. Code picks the WBS items worth showing the model
// (the ones sharing words with the request, so a big WBS still fits a 4k
// context); the model names the affected ones by WBS number with a size and
// a few words on what changes, and lists new work. Code then checks the
// answer: an unknown WBS number is dropped, a "new" item already in the WBS
// becomes an affected one, anything sharing no word with the request is
// flagged and unticked, and the man-days come from the same S/M/L table as
// the SRS draft (lib/srs-wbs.ts), which the PM can edit. The PM reviews
// every row; saving writes the list and the total to the CR. Pure and
// browser-safe — tested in cr-impact-ai.test.ts.

export type WbsRef = { wbsNumber: string; title: string };

/** WBS items sent to the model: about 500 tokens of titles. */
export const MAX_CANDIDATES = 40;
/** The request as the model reads it: about 750 tokens. */
export const MAX_REQUEST_CHARS = 3000;

const STOP = new Set(
  "the and for with from that this into will should must can are was were has have had not but all any our your their its add adds added new make makes use used using also more when then than able need needs each per via user users across whole even later same back another like other others get gets they them out one two three after before".split(
    " "
  )
);
/** Lower-case words of three letters or more, without common filler. */
export const keywords = (s: string): string[] => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 3 && !STOP.has(w));
/** A word without its ending: "payment" → "pay", "answers" → "answer", "progression" → "progress". */
const stem = (w: string) => w.replace(/(?:ments?|ings?|ions?|ers?|ed|es|s)$/, (end) => (w.length - end.length >= 3 ? "" : end));
/** The same word, or one stem starts the other with at least four letters ("chat" and "chatbot"; "dev" isn't "device"). */
const sameWord = (a: string, b: string) => {
  const x = stem(a);
  const y = stem(b);
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
};
const shares = (a: string[], b: string[]) => a.some((x) => b.some((y) => sameWord(x, y)));

/**
 * Each WBS item (in WBS order) with how strongly its title matches the
 * request: the words it shares, each weighted by how rare it is in the WBS
 * ("tour" in every title of a tour app says little, "resume" in two says a lot).
 */
function scoreTasks(request: string, tasks: WbsRef[]): { t: WbsRef; i: number; score: number; matched: string[]; telling: string[] }[] {
  const sorted = [...tasks].sort((a, b) => compareWbsNumbers(a.wbsNumber, b.wbsNumber));
  const req = Array.from(new Set(keywords(request)));
  const words = sorted.map((t) => Array.from(new Set(keywords(t.title))));
  // Titles with the word or a form of it ("service" and "services" are one word here).
  const vocab = Array.from(new Set(words.flat()));
  const df = new Map(vocab.map((x) => [x, words.filter((w) => w.some((y) => sameWord(x, y))).length]));
  // A word in at most 3% of titles (and at least 3 of them) picks items out.
  const rare = Math.max(3, Math.round(sorted.length * 0.03));
  return sorted.map((t, i) => {
    const matched = words[i].filter((x) => req.some((r) => sameWord(r, x)));
    return {
      t,
      i,
      matched,
      telling: matched.filter((x) => (df.get(x) ?? 0) <= rare),
      score: matched.reduce((sum, x) => sum + Math.log(1 + sorted.length / (df.get(x) ?? 1)), 0),
    };
  });
}

/**
 * The WBS items to show the model, in WBS order: all of them for a small
 * WBS, else the `max` matching the request best (scoreTasks). Items sharing
 * nothing are left out of a big WBS.
 */
export function pickCandidates(request: string, tasks: WbsRef[], max = MAX_CANDIDATES): WbsRef[] {
  const scored = scoreTasks(request, tasks);
  if (scored.length <= max) return scored.map((s) => s.t);
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .sort((a, b) => a.i - b.i)
    .map((s) => s.t);
}

export const CR_IMPACT_SCHEMA = {
  type: "object",
  properties: {
    affected: {
      type: "array",
      items: {
        type: "object",
        properties: { wbs: { type: "string" }, size: { type: "string", enum: ["S", "M", "L"] }, change: { type: "string" } },
        required: ["wbs", "size", "change"],
      },
    },
    newWork: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, size: { type: "string", enum: ["S", "M", "L"] } },
        required: ["name", "size"],
      },
    },
  },
  required: ["affected", "newWork"],
} as const;

export const CR_IMPACT_PROMPT = [
  "A client has asked for a change to a software project. You get the change request and the project's WBS items (number and title).",
  "Reply with JSON only, in this shape:",
  '{"affected":[{"wbs":"2.3","size":"M","change":"..."}],"newWork":[{"name":"...","size":"S"}]}',
  "- affected: the existing WBS items whose work has to change because of this request. Use the WBS number exactly as given.",
  "  change: a few words on what changes in that item.",
  "- newWork: work the request needs that no WBS item covers, as short work-item names.",
  "- size of each: S = a small change (about a day), M = a few days, L = about a week or more.",
  "- Only items the request really touches; leave out the rest. Do not invent WBS numbers.",
  "Example request: Let shoppers pay with Apple Pay at checkout.",
  "Example WBS items:",
  "1.1 Login screen",
  "2.1 Checkout page",
  "2.2 Card payment through Stripe",
  "2.3 Order confirmation email",
  "Example answer:",
  '{"affected":[{"wbs":"2.1","size":"S","change":"Add an Apple Pay button"},{"wbs":"2.2","size":"M","change":"Take Apple Pay through Stripe"}],"newWork":[{"name":"Apple Pay merchant set-up and domain verification","size":"S"}]}',
].join("\n");

export function crImpactMessages(request: string, candidates: WbsRef[]): { role: "system" | "user"; content: string }[] {
  const items = candidates.length ? candidates.map((t) => `${t.wbsNumber} ${t.title}`) : ["(no WBS items share words with this request)"];
  return [
    { role: "system", content: CR_IMPACT_PROMPT },
    { role: "user", content: `Change request:\n${request.trim().slice(0, MAX_REQUEST_CHARS)}\n\nWBS items:\n${items.join("\n")}` },
  ];
}

const answerSchema = z.object({
  affected: z.array(z.object({ wbs: z.union([z.string(), z.number()]).optional().nullable(), size: z.string().optional().nullable(), change: z.string().optional().nullable() })).optional().default([]),
  newWork: z.array(z.object({ name: z.string().optional().nullable(), size: z.string().optional().nullable() })).optional().default([]),
});

export type ImpactRow = {
  key: string;
  /** Null for new work. */
  wbsNumber: string | null;
  title: string;
  size: Size;
  /** What changes in an existing item; "" for new work. */
  change: string;
  flags: string[];
  include: boolean;
};

export const FLAG_UNRELATED = "Shares no word with the request: check it";
export const FLAG_IN_WBS = "Already in the WBS";
export const similarFlag = (t: WbsRef, listed: boolean) => `Like ${t.wbsNumber} ${t.title}${listed ? ", already listed" : ""}: new work, or the same item?`;
export const FLAG_SIZE = "No size given: set to M";
export const FLAG_SUGGESTED = "The AI didn't pick this, but it shares words with the request";

const tidy = (s: string | null | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").replace(/^["'\s]+|["'.;\s]+$/g, "").trim().slice(0, max);
const sizeOf = (raw: string | null | undefined): Size | null => {
  const s = (raw ?? "").trim().toUpperCase();
  return s === "S" || s === "M" || s === "L" ? s : s.startsWith("SMALL") ? "S" : s.startsWith("MED") ? "M" : s.startsWith("LARGE") ? "L" : null;
};
const wbsKey = (s: string) => s.trim().replace(/^wbs\s*#?\s*/i, "").replace(/\.$/, "");

/**
 * The model's answer as review rows, affected items first in WBS order,
 * then new work. Throws if the answer isn't the expected JSON (the page
 * retries once). `dropped` counts WBS numbers the model made up.
 */
export function parseImpactAnswer(answer: string, request: string, candidates: WbsRef[], allTasks: WbsRef[]): { rows: ImpactRow[]; dropped: number } {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model didn't answer with JSON.");
  const parsed = answerSchema.parse(JSON.parse(answer.slice(start, end + 1)));
  const req = keywords(request);
  const byNumber = new Map(candidates.map((t) => [wbsKey(t.wbsNumber), t]));
  const byTitle = new Map(allTasks.map((t) => [normalizeTaskTitle(t.title), t]));
  const affected = new Map<string, ImpactRow>();
  const fresh = new Map<string, ImpactRow>();
  let dropped = 0;

  const addAffected = (task: WbsRef, size: Size | null, change: string, extra: string[] = []) => {
    const k = wbsKey(task.wbsNumber);
    if (affected.has(k)) return;
    // The title, not the model's "change" (it copies the request's words into that).
    const related = shares(keywords(task.title), req);
    const flags = [...extra, ...(size ? [] : [FLAG_SIZE]), ...(related ? [] : [FLAG_UNRELATED])];
    affected.set(k, { key: `wbs:${k}`, wbsNumber: task.wbsNumber, title: task.title, size: size ?? "M", change, flags, include: related });
  };

  for (const a of parsed.affected) {
    const raw = tidy(String(a.wbs ?? ""), 80);
    // The model sometimes gives "2.3 Checkout page" or the title alone.
    const task = byNumber.get(wbsKey(raw.split(" ")[0] ?? "")) ?? byNumber.get(wbsKey(raw)) ?? candidates.find((t) => normalizeTaskTitle(t.title) === normalizeTaskTitle(raw));
    if (!task) {
      if (raw) dropped++;
      continue;
    }
    addAffected(task, sizeOf(a.size), tidy(a.change, 200));
  }
  for (const n of parsed.newWork) {
    const name = tidy(n.name, 200);
    if (!name) continue;
    // The same title as a WBS item: that item.
    const existing = byTitle.get(normalizeTaskTitle(name));
    if (existing) {
      addAffected(existing, sizeOf(n.size), "", [FLAG_IN_WBS]);
      continue;
    }
    const k = normalizeTaskTitle(name);
    if (fresh.has(k)) continue;
    const size = sizeOf(n.size);
    const related = shares(keywords(name), req);
    // Every word of a WBS title in the name ("HUD visibility services for the new game", "Game loop & state management
    // for the memory game"): new work like an existing item, or that item? The PM decides; already listed, it starts unticked.
    const nameWords = keywords(name);
    const like = allTasks.find((t) => {
      const w = keywords(t.title);
      return w.length >= 2 && w.every((x) => nameWords.some((y) => sameWord(x, y)));
    });
    const listed = !!like && affected.has(wbsKey(like.wbsNumber));
    fresh.set(k, {
      key: `new:${k}`,
      wbsNumber: null,
      title: name,
      size: size ?? "M",
      change: "",
      flags: [...(like ? [similarFlag(like, listed)] : []), ...(size ? [] : [FLAG_SIZE]), ...(related ? [] : [FLAG_UNRELATED])],
      include: related && !listed,
    });
  }
  const rows = [...Array.from(affected.values()).sort((a, b) => compareWbsNumbers(a.wbsNumber ?? "", b.wbsNumber ?? "")), ...Array.from(fresh.values())];
  return { rows, dropped };
}

/**
 * A list a PM can review: not most of the WBS items shown. A 3B model once
 * marked 23 of 26 as affected, for a new mini game; the page tries again
 * and keeps the shorter list.
 */
export function looksLikeImpact(rows: ImpactRow[], candidates: number): boolean {
  const affected = rows.filter((r) => r.wbsNumber).length;
  return rows.length > 0 && affected <= 12 && rows.length <= 20 && !(affected > 8 && affected > (candidates * 2) / 3);
}

/**
 * Up to `max` WBS items the model didn't pick that match the request
 * strongly — a long rare word in common ("resume", "backend"), or two rare
 * ones; not a short or common one ("visit", "tour") — as unticked rows for
 * the PM to consider: a 3B model missed "Dwell & Resume" for a request
 * about resuming the tour.
 */
export function alsoCheck(request: string, allTasks: WbsRef[], rows: ImpactRow[], max = 5): ImpactRow[] {
  const picked = new Set(rows.map((r) => (r.wbsNumber ? wbsKey(r.wbsNumber) : "")));
  const scored = scoreTasks(request, allTasks);
  return scored
    .filter((s) => (s.telling.length >= 2 || s.telling.some((w) => w.length >= 6)) && !picked.has(wbsKey(s.t.wbsNumber)))
    .sort((a, b) => b.telling.length - a.telling.length || b.score - a.score || a.i - b.i)
    .slice(0, max)
    .sort((a, b) => a.i - b.i)
    .map((s) => ({
      key: `wbs:${wbsKey(s.t.wbsNumber)}`,
      wbsNumber: s.t.wbsNumber,
      title: s.t.title,
      size: "S" as Size,
      change: "",
      flags: [`${FLAG_SUGGESTED} (${s.telling.join(", ")})`],
      include: false,
    }));
}

/** Man-days of the ticked rows, from the size table. */
export function impactManDays(rows: ImpactRow[], sizeDays: SizeDays = DEFAULT_SIZE_DAYS): number {
  return rows.filter((r) => r.include).reduce((sum, r) => sum + (sizeDays[r.size] ?? 0), 0);
}

export const IMPACT_HEADING = "WBS impact (S/M/L):";

/** The ticked rows as the text saved on the CR. */
export function impactText(rows: ImpactRow[]): string {
  const lines = rows
    .filter((r) => r.include && r.title.trim())
    .map((r) => (r.wbsNumber ? `- ${r.wbsNumber} ${r.title.trim()} — ${r.size}${r.change.trim() ? `: ${r.change.trim()}` : ""}` : `- New: ${r.title.trim()} — ${r.size}`));
  return lines.length ? [IMPACT_HEADING, ...lines].join("\n") : "";
}

/** The CR description with the impact list added, replacing one saved before (so saving twice doesn't repeat it). */
export function withImpact(description: string | null, impact: string): string {
  const base = (description ?? "").replace(new RegExp(`\\n*${IMPACT_HEADING.replace(/[()/]/g, "\\$&")}[\\s\\S]*$`), "").trimEnd();
  return [base, impact].filter(Boolean).join("\n\n");
}
