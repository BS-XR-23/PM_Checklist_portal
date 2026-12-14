import { QMS_CRITERION_BY_ID, QMS_TOPICS, type QmsCriterion } from "@/lib/qms-criteria";
import { CHECKLIST_RULES } from "@/lib/checklist-rules-core";
import { factNumbers, keywords, numbersIn, sameWord, sentenceKey, shares, toSentences } from "@/lib/ai-text";
import { mentionsCurrency } from "@/lib/sprint-note-ai";

// "Explain (AI)" on a checklist item (plan section 8, item 10): what the
// item means and what evidence it needs. Only items linked to QMS criteria
// get it, because only those have guidance to explain from. Code gathers
// the facts: the item, its QMS criteria and expected evidence, the QMS
// manager's guidance steps behind them, how the QMS Audit counts the item,
// and the portal rule that can tick it. The page shows those as they are;
// the in-browser model only writes a short "in plain words" paragraph, and
// code drops any sentence with a number, a name, a frequency or an
// automatic tick that isn't in the facts. Nothing is saved on the server.
// Pure and browser-safe — tested in checklist-explain-ai.test.ts.

export type ExplainItem = { type: string; stage: string; itemText: string; qmsRefs: string[]; isRecurring: boolean };

export type ExplainFacts = {
  checklist: string;
  stage: string;
  itemText: string;
  criteria: QmsCriterion[];
  /** QMS topics the criteria sit under, with the manager's steps for them. */
  guidance: { topic: string; steps: string[] }[];
  /** How the QMS Audit counts the item as done. */
  counts: string;
  /** What lets the portal tick the item by itself, if a rule covers it. */
  autoRule: string | null;
};

const CHECKLIST_NAMES: Record<string, string> = {
  PM: "PM Checklist",
  DELIVERY_QA: "QA & Testing Checklist",
  DEVOPS: "DevOps Checklist",
  CREATIVE_XR: "Creative & XR Checklist",
  DEV: "Development Checklist",
};

/** Whether the item has QMS guidance to explain from. */
export const explainable = (item: Pick<ExplainItem, "qmsRefs">) => item.qmsRefs.some((ref) => QMS_CRITERION_BY_ID[ref]);

// Words too common in the guidance to tie a step to an item.
const GENERIC = new Set("project projects client clients customer team update ensure preferably document documents details detail".split(" "));
const tellingWords = (s: string) => Array.from(new Set(keywords(s).filter((w) => !GENERIC.has(w))));
const ALL_STEPS = QMS_TOPICS.flatMap((t) => t.rows.flatMap((r) => (r.step ? [tellingWords(r.step)] : [])));
/** How much a word says: rarer across the guidance says more ("git" more than "release"). */
const weight = (w: string) => Math.log(1 + ALL_STEPS.length / Math.max(1, ALL_STEPS.filter((words) => words.some((x) => sameWord(w, x))).length));
export const MAX_STEPS = 3;

/**
 * The QMS manager's steps that bear on the item: in the topics holding its
 * criteria, the steps sharing the most telling words with the item or
 * those criteria (rare words count more), at most MAX_STEPS, and none
 * scoring under half the best. A step's own row isn't enough: the sheet's
 * step and criterion columns drift apart (Q41's row says "Deploy in
 * Production", a later row "Send Project Closure Report").
 */
function guidanceFor(itemText: string, criteria: QmsCriterion[]): ExplainFacts["guidance"] {
  const ids = criteria.map((c) => c.id);
  const scored: { topic: string; step: string; score: number; order: number }[] = [];
  for (const t of QMS_TOPICS) {
    const own = t.rows.flatMap((r) => (r.criterion && ids.includes(r.criterion.id) ? [r.criterion.text] : []));
    if (!own.length) continue;
    const about = tellingWords([itemText, ...own].join(" "));
    t.rows.forEach((r) => {
      if (!r.step) return;
      const score = tellingWords(r.step)
        .filter((w) => about.some((x) => sameWord(w, x)))
        .reduce((sum, w) => sum + weight(w), 0);
      if (score > 0) scored.push({ topic: t.topic, step: r.step, score, order: scored.length });
    });
  }
  const best = Math.max(0, ...scored.map((s) => s.score));
  const picked = scored
    .filter((s) => s.score >= best / 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_STEPS)
    .sort((a, b) => a.order - b.order);
  const out: ExplainFacts["guidance"] = [];
  for (const p of picked) {
    const g = out.find((x) => x.topic === p.topic) ?? out[out.push({ topic: p.topic, steps: [] }) - 1];
    if (!g.steps.includes(p.step)) g.steps.push(p.step);
  }
  return out;
}

export function toExplainFacts(item: ExplainItem): ExplainFacts {
  const criteria = item.qmsRefs.flatMap((ref) => (QMS_CRITERION_BY_ID[ref] ? [QMS_CRITERION_BY_ID[ref]] : []));
  const rule = item.isRecurring ? null : CHECKLIST_RULES.find((r) => r.type === item.type && item.qmsRefs.includes(r.qmsRef));
  return {
    checklist: CHECKLIST_NAMES[item.type] ?? item.type,
    stage: item.stage,
    itemText: item.itemText.trim(),
    criteria,
    guidance: guidanceFor(item.itemText, criteria),
    counts: item.isRecurring
      ? "Ongoing activity: use Log each time it happens, with a link to the evidence. The QMS Audit counts it once a log has a link."
      : "The QMS Audit counts it once it is marked Completed with an owner, the actual date and a link to the evidence. If it doesn't apply, mark it Not Applicable and give the reason in its notes.",
    autoRule: rule ? rule.label : null,
  };
}

export const EXPLAIN_PROMPT = [
  "You explain one item of a project checklist to the project manager, in plain words.",
  "Use only the facts given. Write 2 to 4 short sentences, as one paragraph:",
  "- What the item asks the PM to do, and why it matters for the project.",
  "- What to keep as evidence, based on the expected evidence given.",
  "- If the guidance has a practical tip, one tip from it.",
  "Do not add tools, documents, people, numbers, deadlines or how often, unless they are in the facts. Do not copy the item or the guidance word for word.",
  "No greeting, headings, lists or markdown.",
  "Example facts:",
  "Checklist: QA & Testing Checklist",
  "Stage: Test planning",
  "Item: Agree the test devices with the client",
  "QMS criterion QX: Device list agreed",
  "Expected evidence for QX: Email or meeting notes",
  "QMS guidance (topic Test Planning):",
  "- List the devices the client's users have. Confirm the list before testing starts so the results are accepted.",
  "Example answer:",
  "This item asks you to agree with the client which devices the app will be tested on, so the test results are accepted later. Keep the client's email or the meeting notes where the list was agreed, and link it on the item. Confirm the list before testing starts, based on the devices the client's users actually have.",
].join("\n");

/**
 * The facts as the model reads them; also the reference for the checks in
 * cleanExplanation. How the item counts and the portal's rule aren't in
 * it: the panel shows those as they are, and a small model only garbles
 * them ("If the client doesn't need it, mark it Not Applicable").
 */
export function explainFactsText(f: ExplainFacts): string {
  const lines = [`Checklist: ${f.checklist}`, `Stage: ${f.stage}`, `Item: ${f.itemText}`];
  for (const c of f.criteria) lines.push(`QMS criterion ${c.id}: ${c.text}`, `Expected evidence for ${c.id}: ${c.evidence}`);
  for (const g of f.guidance) lines.push(`QMS guidance (topic ${g.topic}):`, ...g.steps.map((s) => `- ${s}`));
  return lines.join("\n");
}

export function explainMessages(f: ExplainFacts): { role: "system" | "user"; content: string }[] {
  return [
    { role: "system", content: EXPLAIN_PROMPT },
    { role: "user", content: `Facts:\n${explainFactsText(f)}` },
  ];
}

// Short forms a sentence may use though the facts spell them out or don't need them.
const KNOWN_NAMES = new Set(["pm", "pms", "qms", "wbs", "srs", "cr", "crs", "uat", "id", "ids", "pdf", "tl", "kt", "td", "ai", "i", "ok", "qa", "ui", "ux", "erp", "cpi", "spi", "sp", "epic", "epics"]);
const LABEL = /^(?:answer|explanation|in plain words|summary|item|checklist|stage)\s*:\s*/i;
const META = /\b(?:the facts|as an ai|i hope|let me know|feel free|in summary|this paragraph|example)\b/i;
// The prompt's example, showing through in an answer about something else.
const EXAMPLE = /\bdevices?\b|\bresults are accepted\b/i;
// A sentence about what to keep as evidence.
const EVIDENCE_TALK = /\bevidence\b|\bproof\b/i;
// Status talk the panel already shows from code, and which the model gets wrong.
const STATUS_TALK = /\bnot applicable\b|\bQMS Audit\b|\bmark(?:ed)? (?:it )?(?:as )?completed?\b/i;
const GREETING = /^(?:hi|hello|dear|sure|certainly|of course)\b/i;
// Says the portal ticks it: the model isn't told, so it's a guess either way.
const AUTOMATIC = /\bautomatic(?:ally)?\b|\bby itself\b|\bthe portal (?:will |can )?(?:tick|complete|mark)/i;
// How often: each one must be in the facts as a frequency ("1-3 weeks long" doesn't make "weekly" right).
const FREQUENCY: [RegExp, RegExp][] = [
  [/\bdaily\b|\b(?:every|each) day\b/i, /\bdaily\b|\b(?:every|each|per|a) day\b/i],
  [/\bweekly\b|\b(?:every|each) week\b/i, /\bweekly\b|\b(?:every|each|per|a) week\b/i],
  [/\bfortnightly\b|\bbi-?weekly\b|\bevery two weeks\b|\btwice a month\b/i, /\bfortnight|\btwice\b|\b2 times a month\b/i],
  [/\bmonthly\b|\b(?:every|each) month\b/i, /\bmonthly\b|\b(?:every|each|per|a) month\b/i],
  [/\bquarterly\b|\b(?:every|each) quarter\b/i, /\bquarterly\b|\b(?:every|each|per|a) quarter\b/i],
  [/\bannual(?:ly)?\b|\byearly\b|\b(?:every|each) year\b/i, /\bannual|\byearly\b|\b(?:every|each|per|a) year\b/i],
  [/\b(?:every|each) sprint\b/i, /\bsprint\b/i],
];

/**
 * "a Work Breakdown Structure (WBS)" → "a WBS": the model spells out short
 * forms, sometimes wrongly ("Software Requirements Specification"), and the
 * spelled-out words would fail the name check. Only when the words'
 * initials make the short form.
 */
export function foldAcronyms(text: string): string {
  return text.replace(/((?:[A-Za-z]+[\s-]+){1,6})\(([A-Z]{2,6})\)/g, (whole, before: string, short: string) => {
    const words = before.trim().split(/[\s-]+/);
    const n = short.length;
    if (words.length < n) return whole;
    const initials = words.slice(-n).map((w) => w[0].toUpperCase()).join("");
    if (initials !== short) return whole;
    const keep = words.slice(0, -n).join(" ");
    return `${keep ? `${keep} ` : ""}${short}`;
  });
}

/** Capitalised words past a sentence's first word (and not after a colon) — names of tools, documents or people. */
function namesIn(s: string): string[] {
  const words = s.replace(/[“”"'‘’()]/g, " ").split(/\s+/);
  const out: string[] = [];
  for (let i = 1; i < words.length; i++) {
    if (/[:.!?]$/.test(words[i - 1])) continue;
    const w = words[i].replace(/[^A-Za-z&/-]+$/, "").replace(/^[^A-Za-z]+/, "");
    if (/^[A-Z]/.test(w)) out.push(w);
  }
  return out;
}

/**
 * The model's text, made safe to show: markdown and labels removed; a
 * short forms folded back (foldAcronyms); a sentence dropped if it has a
 * number, a capitalised name or a frequency that isn't in the facts, says
 * the portal ticks the item, talks about statuses or the QMS Audit (the
 * panel shows how the item counts), names evidence that isn't the
 * criteria's, echoes the prompt's example, names a
 * currency, greets, or talks about the facts; repeats removed; at most 4
 * sentences and 700 characters, as one paragraph.
 */
export function cleanExplanation(text: string, f: ExplainFacts): string {
  const facts = explainFactsText(f);
  const known = factNumbers(facts);
  const factWords = new Set(facts.toLowerCase().split(/[^a-z0-9&]+/).filter(Boolean));
  const knownName = (w: string) => w.split(/[/&-]/).every((part) => !part || KNOWN_NAMES.has(part.toLowerCase()) || factWords.has(part.toLowerCase()) || factWords.has(part.toLowerCase().replace(/s$/, "")));
  // Evidence the model names must be the criteria's: "Keep the ERP upload record" for a CPI sheet is dropped.
  const evidenceWords = keywords(f.criteria.map((c) => c.evidence).join(" "));
  const seen = new Set<string>();
  const kept = toSentences(foldAcronyms(text), LABEL).filter((s) => {
    if (GREETING.test(s) || META.test(s) || STATUS_TALK.test(s) || mentionsCurrency(s)) return false;
    if (EXAMPLE.test(s) && !EXAMPLE.test(facts)) return false;
    if (EVIDENCE_TALK.test(s) && !shares(keywords(s), evidenceWords)) return false;
    if (!numbersIn(s).every(known)) return false;
    if (!namesIn(s).every(knownName)) return false;
    if (AUTOMATIC.test(s)) return false;
    if (FREQUENCY.some(([said, needs]) => said.test(s) && !needs.test(facts))) return false;
    const key = sentenceKey(s);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const out = kept.slice(0, 4).join(" ").replace(/\s+/g, " ").trim();
  return out.length > 700 ? out.slice(0, 700).replace(/\s+\S*$/, "") : out;
}

/** Two sentences or more, and enough words to say something; else the panel retries once. */
export function looksLikeExplanation(text: string): boolean {
  return toSentences(text).length >= 2 && text.split(/\s+/).filter(Boolean).length >= 18;
}

/** A short key for the browser's cache of explanations: the model and the facts it read. */
export function explainCacheKey(modelId: string, f: ExplainFacts): string {
  const s = `${modelId}\n${explainFactsText(f)}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `checklist-explain:v1:${h.toString(36)}`;
}
