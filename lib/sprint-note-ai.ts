import type { SprintReportData } from "@/lib/sprint-report";

// AI-drafted PM note for the sprint report (plan section 8, item 2).
//
// The report already has every task and every number, and its review summary
// is written by code (sprintSummary in lib/sprint-report.ts), including what
// carries over. The small in-browser model only writes the PM's note that
// follows it: what was delivered, in plain words, and what's next. It gets
// task titles only, never story points, hours or money, and is told to write
// no numbers. Carry-over is left out on purpose: tried on a real sprint, a
// 3B model said "nothing carried over" when two items had. cleanSprintNote
// drops any sentence about money (the client reads this report) or about
// carry-over (the summary states it correctly). The PM edits the draft before making
// the report. Pure and browser-safe — tested in sprint-note-ai.test.ts.

export type SprintNoteFacts = {
  projectName: string;
  sprintName: string;
  goal: string | null;
  planOnly: boolean;
  closed: boolean;
  completed: { title: string; milestone: string | null }[];
  next: { name: string; goal: string | null; tasks: string[] } | null;
  /** Tasks left out to fit the model's 4k context, per list. */
  omitted: { completed: number; next: number };
};

/** Enough titles to describe a sprint while the prompt stays well inside a 4k context. */
export const MAX_TASKS_PER_LIST = 30;

const short = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The facts the model sees: task titles only, no points or money. */
export function toSprintNoteFacts(d: SprintReportData, max = MAX_TASKS_PER_LIST): SprintNoteFacts {
  // For a plan-only report, d.plan is this sprint itself.
  const nextTasks = d.plan?.tasks ?? [];
  return {
    projectName: d.projectName,
    sprintName: d.sprintName,
    goal: d.goal,
    planOnly: d.planOnly,
    closed: d.closed,
    completed: d.completed.slice(0, max).map((t) => ({ title: short(t.title), milestone: t.milestone })),
    next: d.plan ? { name: d.plan.name, goal: d.plan.goal, tasks: nextTasks.slice(0, max).map((t) => short(t.title)) } : null,
    omitted: {
      completed: Math.max(0, d.completed.length - max),
      next: Math.max(0, nextTasks.length - max),
    },
  };
}

const REVIEW_PROMPT = [
  "You write the project manager's note in a sprint report that goes to the client.",
  "The report already lists every task and gives every number. Your note explains the sprint in plain words.",
  "Write two short paragraphs, under 120 words in total, as plain text: no headings, no bullet points, no markdown.",
  "1. What we delivered this sprint, grouped into two to four themes in business terms. Do not list every task.",
  "2. What the next sprint will focus on, grouped the same way. If there is no next sprint, say the next steps are being planned.",
  "Do not say whether all the work was completed, carried over, on time or late: the report covers that.",
  "Rules:",
  "- Use only the facts given. Do not invent features, reasons or problems.",
  "- Write no numbers, percentages, dates, prices or money.",
  "- Do not name people and do not promise delivery dates.",
  '- Write as the team ("we"), in clear, friendly, professional English.',
].join("\n");

const PLAN_PROMPT = [
  "You write the project manager's note in a sprint plan that goes to the client.",
  "The plan already lists every task and gives every number. Your note explains the coming sprint in plain words.",
  "Write two short paragraphs, under 110 words in total, as plain text: no headings, no bullet points, no markdown.",
  "1. What this sprint will focus on, starting from its goal if there is one.",
  "2. The main pieces of work in business terms, with related tasks described together in one sentence. Do not list every task, and do not use headings or labels.",
  "Rules:",
  "- Use only the facts given. Do not invent features, reasons or problems.",
  "- Write no numbers, percentages, dates, prices or money.",
  "- Do not name people and do not promise delivery dates.",
  '- Write as the team ("we"), in clear, friendly, professional English.',
].join("\n");

// Nothing completed yet (a sprint just started): a "delivered" paragraph would
// only be invented — a 3B model described the next sprint's tasks as done.
const NEXT_ONLY_PROMPT = [
  "You write the project manager's note in a sprint report that goes to the client.",
  "The report already lists every task and gives every number. Nothing in this sprint is completed yet.",
  "Write one short paragraph, under 70 words, as plain text: no headings, no bullet points, no markdown.",
  "Say what the next sprint will focus on, grouped into two to four themes in business terms. Do not list every task.",
  "If there is no next sprint, write one sentence saying the next steps are being planned.",
  "Rules:",
  "- Use only the facts given. Do not invent features, reasons or problems.",
  "- Do not describe any work as done or delivered.",
  "- Write no numbers, percentages, dates, prices or money.",
  "- Do not name people and do not promise delivery dates.",
  '- Write as the team ("we"), in clear, friendly, professional English.',
].join("\n");

// A worked example, given as an earlier turn of the chat rather than inside
// the instructions: in the browser (Qwen 2.5 3B, q4f16) an inline example
// left the model echoing the task list back, unpunctuated, on a real sprint
// of 12 done and 18 next tasks. As a turn, 6 of 6 drafts read as a note.
const exampleFacts = (delivered: string[]) =>
  [
    "Project: Shop app",
    "Sprint: Sprint 2",
    "Sprint goal: (none set)",
    `Sprint status: ${delivered.length ? "closed" : "still running"}`,
    "",
    "Delivered:",
    ...(delivered.length ? delivered.map((t) => `- ${t}`) : ["- (nothing completed)"]),
    "",
    "Next sprint: Sprint 3",
    "Next sprint goal: (none set)",
    "Next sprint work:",
    "- Payment gateway",
    "- Refunds",
    "- Order history",
  ].join("\n");
const EXAMPLE_PLAN_FACTS = [
  "Project: Shop app",
  "Sprint: Sprint 3",
  "Sprint goal: Customers can pay online",
  "",
  "Planned work:",
  "- Payment gateway integration",
  "- Card payment screen",
  "- Refund requests",
  "- Refund approval for admins",
  "- Order history list",
  "- Order details page",
].join("\n");
const EXAMPLE_PLAN = [
  "This sprint we will focus on letting customers pay online, so an order can go from cart to payment without leaving the app.",
  "",
  "We will connect the payment gateway and build the card payment screen, add refunds that customers can request and admins can approve, and give customers an order history where they can see each order's details.",
].join("\n");
const EXAMPLE_NEXT = "Next sprint we will focus on payments: the payment gateway, refunds, and an order history so people can see what they have bought.";
const EXAMPLE_REVIEW = [
  "This sprint we delivered the account basics: people can now sign in, reset their password and manage their profile, and the app is ready to send push notifications.",
  "",
  EXAMPLE_NEXT,
].join("\n");

const more = (n: number) => (n > 0 ? `\n- …and ${n} more` : "");

/** Which note the model writes: a sprint review, a plan, or (nothing done yet) only what's next. */
export type NoteKind = "review" | "plan" | "next";
export const noteKind = (f: SprintNoteFacts): NoteKind => (f.planOnly ? "plan" : f.completed.length ? "review" : "next");

type Message = { role: "system" | "user" | "assistant"; content: string };

/** The facts as plain-text lists: the prompt's last turn, and what the cover email checks numbers against. */
export function sprintNoteFactsText(f: SprintNoteFacts): string {
  const lines: string[] = [`Project: ${f.projectName}`, `Sprint: ${f.sprintName}`, `Sprint goal: ${f.goal ?? "(none set)"}`];
  if (f.planOnly) {
    const tasks = f.next?.tasks ?? [];
    lines.push("", "Planned work:", ...(tasks.length ? tasks.map((t) => `- ${t}`) : ["- (no tasks yet)"]));
    if (f.omitted.next) lines.push(more(f.omitted.next).trim());
    return lines.join("\n");
  }
  lines.push(`Sprint status: ${f.closed ? "closed" : "still running"}`);
  lines.push("", "Delivered:", ...(f.completed.length ? f.completed.map((t) => `- ${t.title}${t.milestone ? ` (${t.milestone})` : ""}`) : ["- (nothing completed)"]));
  if (f.omitted.completed) lines.push(more(f.omitted.completed).trim());
  if (f.next) {
    lines.push("", `Next sprint: ${f.next.name}`, `Next sprint goal: ${f.next.goal ?? "(none set)"}`, "Next sprint work:", ...(f.next.tasks.length ? f.next.tasks.map((t) => `- ${t}`) : ["- (not planned yet)"]));
    if (f.omitted.next) lines.push(more(f.omitted.next).trim());
  } else {
    lines.push("", "Next sprint: (not planned yet)");
  }
  return lines.join("\n");
}

/** The prompt: instructions, a worked example (not for a plan), then the facts. */
export function sprintNoteMessages(f: SprintNoteFacts): Message[] {
  const facts: Message = { role: "user", content: sprintNoteFactsText(f) };
  const kind = noteKind(f);
  if (kind === "plan")
    return [
      { role: "system", content: PLAN_PROMPT },
      { role: "user", content: EXAMPLE_PLAN_FACTS },
      { role: "assistant", content: EXAMPLE_PLAN },
      facts,
    ];
  return [
    { role: "system", content: kind === "review" ? REVIEW_PROMPT : NEXT_ONLY_PROMPT },
    { role: "user", content: exampleFacts(kind === "review" ? ["Login screen", "Password reset", "Profile page", "Push notification setup"] : []) },
    { role: "assistant", content: kind === "review" ? EXAMPLE_REVIEW : EXAMPLE_NEXT },
    facts,
  ];
}

// A money figure: a currency, or a number next to a money word. "Invoice
// generation" as a feature stays; "the invoice of 40,000" goes.
const CURRENCY = /[$€£৳]|\b(usd|bdt|eur|gbp|tk|taka|dollars?|euros?|lakh|crore)\b/i;
const MONEY_WORD = /\b(budget|cost|costs|costing|price|prices|priced|fee|fees|invoice|invoices|invoiced|billed|billing|paid|payment|payments|spend|spent|rate)\b/i;
/** A currency in a sentence; also used by the UAT report's note (lib/uat-note-ai.ts). */
export const mentionsCurrency = (sentence: string) => CURRENCY.test(sentence);
const mentionsMoney = (sentence: string) => mentionsCurrency(sentence) || (/\d/.test(sentence) && MONEY_WORD.test(sentence));
// In a review, the first paragraph is what was delivered: "next sprint" talk and
// future tense belong in the last one (small models leak them into the first).
const NEXT = /\b(?:next|coming|upcoming|following) sprint\b|\bwill\b|\bwe'll\b|\bgoing to\b|\bplan to\b/i;
// Completion and schedule claims ("all planned work completed", "on time"),
// which the code-written summary states correctly; a 3B model got them wrong.
const STATUS =
  /\ball\b[^.!?]{0,40}\b(?:complete|completed|done|delivered|finished|in place|ready|wrapped up)\b|\beverything\b[^.!?]{0,30}\b(?:complete|completed|done|delivered|finished|in place|ready|wrapped up)\b|\bfully (?:complete|completed|delivered)\b|\bon (?:time|schedule|track)\b|\b(?:ahead of|behind) schedule\b|\bdelay(?:s|ed)?\b|\blate\b/i;
// A fact label echoed back ("Sprint 0.3 status: Closed.", "Next sprint: Sprint 0.4.").
const LABEL = /^(?:sprint [\w.-]+ )?(?:status|sprint status|next sprint|sprint goal|next sprint goal|project|sprint)\s*:/i;
// Talk about the note itself ("divided into themes: …", "we don't have a
// specific goal"), and a label standing in for a sentence ("Chat UI &
// Routing: building …"): in the browser a plan came back as a "Key themes:"
// list of these.
const META = /\bthemes?\b|\b(?:no|without an?|won't have an?|don't have an?)\s+(?:specific\s+|set\s+)?(?:sprint\s+)?goal\b|\bgoal (?:is|was|has not been|hasn't been) (?:not )?set\b|\(none set\)/i;
const LABEL_LEAD = /^(?:[A-Z][\w'-]*|&|and|of|the|for|to)(?:\s+(?:[A-Z][\w'-]*|&|and|of|the|for|to))*\s*:\s/;
// Carry-over, which the code-written summary already states correctly.
const CARRY = /\bcarr(?:y|ies|ied|ying)\b|\bcarry-?over\b|\bleft (?:over|unfinished)\b|\bscope was (?:fully )?completed\b|\bunfinished\b|\bspill(?:ed|s)? ?over\b/i;

/**
 * The model's text, made safe to drop into the note: markdown and paragraph
 * labels removed, any sentence about money (the client reads this report),
 * carry-over, or whether the work was all done or on time (the summary
 * states those) dropped, whitespace tidied, at most
 * 3,000 characters (the note's limit).
 */
export function cleanSprintNote(text: string, kind: NoteKind = "review"): string {
  const paragraphs = text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .split("\n")
        // A heading line is only a label: drop it.
        .filter((line) => !/^\s*#{1,6}\s/.test(line))
        .map((line) =>
          line
            .replace(/\*\*|__|`/g, "")
            .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")
            .replace(/^\s*(?:paragraph\s*\d+|highlights|delivered|carried over|carry[- ]over|next sprint(?: focus)?|summary)\s*[:\-–]\s*/i, "")
            .trim()
        )
        .filter(Boolean)
        .join(" ")
    )
    // Sentence ends are . ! ? followed by a space, so "Sprint 0.4" stays whole.
    .map((p) => p.split(/(?<=[.!?]["')\]]?)\s+/).map((s) => s.trim()).filter(Boolean))
    .filter((p) => p.length > 0);

  const seen = new Set<string>();
  const kept = paragraphs
    .map((sentences, i) =>
      sentences
        .filter((s) => {
          if (mentionsMoney(s) || CARRY.test(s) || STATUS.test(s) || LABEL.test(s) || META.test(s) || LABEL_LEAD.test(s)) return false;
          if (kind === "review" && i < paragraphs.length - 1 && NEXT.test(s)) return false;
          const key = s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .join(" ")
    )
    .filter(Boolean);
  const out = kept
    .join("\n\n")
    .replace(/[ \t]+/g, " ")
    // "Sprint 0.5, we will…" → "In Sprint 0.5, we will…"
    .replace(/(^|\n)(Sprint [\w.-]+), (we|our)\b/g, "$1In $2, $3")
    .trim();
  return out.length > 3000 ? out.slice(0, 3000).replace(/\s+\S*$/, "") : out;
}

/**
 * Whether a cleaned draft reads as a note rather than a dump of task titles
 * (a 3B model sometimes answers with a comma-separated list). The page
 * retries once when it doesn't.
 */
export function looksLikeNote(text: string): boolean {
  if (!text || !/\b(we|our|we'll|we've)\b/i.test(text)) return false;
  return text.split(/\n\s*\n/).every((p) => {
    const words = p.split(/\s+/).filter(Boolean).length;
    const commas = (p.match(/,/g) ?? []).length;
    return words >= 5 && commas / words < 0.2;
  });
}
