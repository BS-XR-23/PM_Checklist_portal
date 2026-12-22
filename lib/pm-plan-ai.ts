import { z } from "zod";
import { factNumbers, keywords, numbersIn, sameWord, sentenceKey } from "@/lib/ai-text";

// "Draft from a brief" on the PM Plan's Charter (plan section 8): the PM
// pastes a brief (the RFP summary, the proposal, kickoff notes or the
// client's email) and the in-browser model drafts five charter fields: the
// objective, scope in, scope out, success criteria, and assumptions &
// constraints. Timeline, budget and PM authority aren't drafted: they come
// from the contract and the project's dates (Auto-fill covers those).
// Code checks every line against the brief: a line that mostly uses words
// the brief doesn't, or a number the brief doesn't give, is flagged and starts
// unticked; a line in both scope in and scope out is flagged on the out side;
// a copy of the prompt's example is dropped. The PM reviews every line and
// picks, per field, whether it fills, adds below or replaces what's written.
// Pure and browser-safe — tested in pm-plan-ai.test.ts.

/** The brief as the model reads it: about 1,250 tokens, leaving room for the prompt and the answer in a 4k context. */
export const MAX_BRIEF_CHARS = 5000;
/** Lines kept per list, and the longest line. */
export const MAX_ITEMS = 10;
const MAX_LINE = 240;
const MAX_OBJECTIVE = 700;

export type CharterDraftField = "charterObjective" | "charterScopeIn" | "charterScopeOut" | "charterSuccessCriteria" | "charterAssumptions";

/** The fields drafted, in the Charter's order, with the key the model answers under. */
export const CHARTER_DRAFT_FIELDS: { field: CharterDraftField; key: "objective" | "scopeIn" | "scopeOut" | "successCriteria" | "assumptions"; label: string; list: boolean }[] = [
  { field: "charterObjective", key: "objective", label: "Objective", list: false },
  { field: "charterScopeIn", key: "scopeIn", label: "Scope (In)", list: true },
  { field: "charterScopeOut", key: "scopeOut", label: "Scope (Out)", list: true },
  { field: "charterSuccessCriteria", key: "successCriteria", label: "Success Criteria", list: true },
  { field: "charterAssumptions", key: "assumptions", label: "Assumptions & Constraints", list: true },
];

export const isCharterDraftField = (f: string): f is CharterDraftField => CHARTER_DRAFT_FIELDS.some((d) => d.field === f);

const list = { type: "array", items: { type: "string" } } as const;
export const CHARTER_SCHEMA = {
  type: "object",
  properties: { objective: { type: "string" }, scopeIn: list, scopeOut: list, successCriteria: list, assumptions: list },
  required: ["objective", "scopeIn", "scopeOut", "successCriteria", "assumptions"],
} as const;

const EXAMPLE_BRIEF =
  "Greenleaf Clinics wants a patient app for iOS and Android to book appointments and get reminders, live before the 1 March flu season. It must connect to their existing booking system through its API. Payments stay at the front desk for now; a web version may come later. Budget is fixed. Greenleaf will provide the API documentation and test accounts by week 2. They expect 5,000 downloads in the first three months.";
const EXAMPLE_ANSWER = {
  objective: "Build a patient app for iOS and Android that lets Greenleaf Clinics' patients book appointments and get reminders, live before the 1 March flu season.",
  scopeIn: ["iOS and Android patient app", "Appointment booking", "Appointment reminders", "Connection to the existing booking system through its API"],
  scopeOut: ["Payments in the app (they stay at the front desk)", "A web version"],
  successCriteria: ["The app is live before 1 March", "5,000 downloads in the first three months"],
  assumptions: ["Greenleaf provides the API documentation and test accounts by week 2", "The budget is fixed"],
};

export const CHARTER_PROMPT = [
  "You help a project manager write a project charter from a brief. Reply with JSON only, in this shape:",
  '{"objective":"...","scopeIn":["..."],"scopeOut":["..."],"successCriteria":["..."],"assumptions":["..."]}',
  "- objective: one or two sentences on what the project builds, for whom and why.",
  "- scopeIn: the features and deliverables the brief asks for, each a short line.",
  "- scopeOut: what the brief says is excluded, deferred or for a later phase. Leave it empty if the brief says nothing.",
  "- successCriteria: how the client will judge success, measurable where the brief gives a number or date.",
  "- assumptions: what the project depends on or is limited by: client inputs, deadlines, budget, technology, access.",
  "Rules:",
  "- Only what the brief says. Do not invent features, numbers, dates or names.",
  "- Short lines, no bullets or numbering inside the strings.",
  `Example brief: ${EXAMPLE_BRIEF}`,
  `Example answer: ${JSON.stringify(EXAMPLE_ANSWER)}`,
].join("\n");

export function charterMessages(brief: string, projectName?: string): { role: "system" | "user"; content: string }[] {
  const head = projectName?.trim() ? `Project: ${projectName.trim()}\n\n` : "";
  return [
    { role: "system", content: CHARTER_PROMPT },
    { role: "user", content: `${head}Brief:\n${brief.trim().slice(0, MAX_BRIEF_CHARS)}` },
  ];
}

const text = z.union([z.string(), z.number()]).optional().nullable();
const lines = z.union([z.array(text), z.string()]).optional().nullable();
const answerSchema = z.object({ objective: z.union([text, z.array(text)]), scopeIn: lines, scopeOut: lines, successCriteria: lines, assumptions: lines });

export type DraftLine = { key: string; text: string; flags: string[]; include: boolean };
export type CharterDraft = Record<CharterDraftField, DraftLine[]>;

export const FLAG_NOT_IN_BRIEF = "Mostly not in the brief: the AI may have added it";
export const numberFlag = (ns: number[]) => `Number${ns.length === 1 ? "" : "s"} not in the brief: ${ns.join(", ")}`;
export const FLAG_ALSO_IN = "Also in Scope (In): which is it?";

const tidy = (s: unknown, max: number) =>
  String(s ?? "")
    .replace(/\s+/g, " ")
    .replace(/^\s*(?:[-*•●]|\d+[.)])\s+/, "")
    .replace(/^["'“”\s]+|["'“”\s]+$/g, "")
    .trim()
    .slice(0, max);

const EXAMPLE_KEYS = new Set([EXAMPLE_ANSWER.objective, ...EXAMPLE_ANSWER.scopeIn, ...EXAMPLE_ANSWER.scopeOut, ...EXAMPLE_ANSWER.successCriteria, ...EXAMPLE_ANSWER.assumptions].map(sentenceKey));

/** At least half of the line's own words (or a form of them) are in the brief. */
function inBrief(line: string, briefWords: string[]): boolean {
  const w = Array.from(new Set(keywords(line)));
  if (w.length === 0) return true;
  return w.filter((x) => briefWords.some((b) => sameWord(x, b))).length / w.length >= 0.5;
}

/**
 * The model's answer as review lines per field, checked against the brief.
 * Throws if the answer isn't the expected JSON (the page retries once).
 * `dropped` counts lines copied from the prompt's example.
 */
export function parseCharterAnswer(answer: string, brief: string): { draft: CharterDraft; dropped: number } {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model didn't answer with JSON.");
  const parsed = answerSchema.parse(JSON.parse(answer.slice(start, end + 1)));
  const read = brief.slice(0, MAX_BRIEF_CHARS);
  const briefWords = Array.from(new Set(keywords(read)));
  const isFact = factNumbers(read);
  const briefKey = sentenceKey(read);
  let dropped = 0;

  const check = (field: CharterDraftField, raw: string, i: number): DraftLine | null => {
    const t = tidy(raw, field === "charterObjective" ? MAX_OBJECTIVE : MAX_LINE).replace(/[;,]+$/, "");
    if (!t) return null;
    const grounded = inBrief(t, briefWords);
    // A line from the prompt's example the brief doesn't share: a small model echoing it.
    if (EXAMPLE_KEYS.has(sentenceKey(t)) && !briefKey.includes(sentenceKey(t))) {
      dropped++;
      return null;
    }
    const invented = Array.from(new Set(numbersIn(t).filter((n) => !isFact(n))));
    const flags = [...(grounded ? [] : [FLAG_NOT_IN_BRIEF]), ...(invented.length ? [numberFlag(invented)] : [])];
    return { key: `${field}:${i}`, text: t, flags, include: flags.length === 0 };
  };

  const asList = (v: unknown): string[] =>
    v == null ? [] : Array.isArray(v) ? v.map((x) => String(x ?? "")) : String(v).split(/\n+|;\s+/);

  const draft = {} as CharterDraft;
  for (const d of CHARTER_DRAFT_FIELDS) {
    const v = parsed[d.key];
    const raw = d.list ? asList(v) : [Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean).join(" ") : String(v ?? "")];
    const seen = new Set<string>();
    const out: DraftLine[] = [];
    raw.forEach((r, i) => {
      const line = check(d.field, r, i);
      if (!line) return;
      const k = sentenceKey(line.text);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(line);
    });
    draft[d.field] = out.slice(0, d.list ? MAX_ITEMS : 1);
  }
  // The same thing in and out of scope: the PM decides; the out line starts unticked.
  const inKeys = new Set(draft.charterScopeIn.map((l) => sentenceKey(l.text)));
  draft.charterScopeOut = draft.charterScopeOut.map((l) => (inKeys.has(sentenceKey(l.text)) ? { ...l, flags: [...l.flags, FLAG_ALSO_IN], include: false } : l));
  return { draft, dropped };
}

/** Lines in the whole draft; an answer with none is retried. */
export const draftSize = (d: CharterDraft) => CHARTER_DRAFT_FIELDS.reduce((n, f) => n + d[f.field].length, 0);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The ticked lines as the field's rich text: a paragraph for the objective, a bullet list otherwise; "" when none. */
export function draftHtml(field: CharterDraftField, rows: DraftLine[]): string {
  const kept = rows.filter((r) => r.include && r.text.trim()).map((r) => esc(r.text.trim()));
  if (kept.length === 0) return "";
  if (field === "charterObjective") return kept.map((t) => `<p>${t}</p>`).join("");
  return `<ul>${kept.map((t) => `<li>${t}</li>`).join("")}</ul>`;
}

/** A rich-text value with its tags taken out: "" means the field is empty. */
export const plainText = (html: string | null | undefined) =>
  (html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export type DraftMode = "replace" | "add";

/** The field's new value: the draft in place of what's written, or below it. */
export function mergeDraft(existing: string | null | undefined, html: string, mode: DraftMode): string {
  if (!plainText(html)) return existing ?? "";
  if (mode === "add" && plainText(existing)) return `${existing}${html}`;
  return html;
}
