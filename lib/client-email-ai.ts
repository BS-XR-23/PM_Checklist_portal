import { factNumbers, numbersIn, sentenceKey, toSentences } from "@/lib/ai-text";
import { fmtReportDate } from "@/lib/sprint-report";
import { cleanSprintNote, looksLikeNote, mentionsCurrency, noteKind, sprintNoteFactsText, type SprintNoteFacts } from "@/lib/sprint-note-ai";
import { cleanUatNote, looksLikeUatNote, uatNoteMessages, uatNoteNeeded, type UatNoteFacts } from "@/lib/uat-note-ai";

// Client emails drafted with the in-browser model (plan section 8, item 8):
// the sprint report's cover email, the UAT sign-off request and a
// milestone's delay notice. Code writes everything that's a fact — the
// subject, greeting, what's attached, every date and count, the ask and the
// sign-off — and the model writes one paragraph in between: the sprint's
// highlights, what still stands in the way of sign-off (the UAT report's
// own blockers note), or why a milestone moved and what we're doing about
// it, from the PM's own words. Each paragraph is cleaned like the notes are
// (numbers not in the facts, money, apologies and greetings the email
// already has). Nothing is sent: the PM copies the email or opens it in
// their mail app. Pure and browser-safe — tested in client-email-ai.test.ts.

type Message = { role: "system" | "user" | "assistant"; content: string };

/** The model's part of an email: the prompt and how to clean and check what comes back. */
export type EmailParagraphJob = {
  messages: Message[];
  clean: (text: string) => string;
  looksOk: (text: string) => boolean;
  maxTokens: number;
};

export type ClientEmail = {
  subject: string;
  /** The whole email around the model's paragraph ("" while there's none yet). */
  compose: (paragraph: string) => string;
  /** Absent when code writes the whole email (a UAT run with nothing open). */
  paragraph?: EmailParagraphJob;
};

/** Who the email is from and to. `client` is the project's client (an organisation), if set. */
export type EmailContext = {
  projectName: string;
  client: string | null;
  sender: string;
};

export const greeting = (client: string | null) => (client?.trim() ? `Dear ${client.trim()} team,` : "Hello,");
const signOff = (sender: string) => `Best regards,\n${sender}`;
const assemble = (ctx: EmailContext, parts: (string | null | undefined | false)[]) =>
  [greeting(ctx.client), ...parts.map((p) => (p || "").trim()).filter(Boolean), signOff(ctx.sender)].join("\n\n");

// What the code-written parts of every email already say, so a sentence of the model's saying it again goes.
const GREETING =
  /^(?:dear|hi|hello|greetings)\b|\b(?:best|kind|warm) regards\b|\bsincerely\b|\bhope (?:this|you)\b|\bplease find\b|\battached\b|\b(?:let us know|reach out|get in touch)\b|\bany questions\b|\bthank you\b|\bthanks\b/i;
const APOLOGY = /\bsorry\b|\bapologi[sz]e|\bapology\b|\bregret\b|\binconvenience\b/i;
const CONNECTOR = /^(?:additionally|also|moreover|furthermore|in addition),\s*/i;

/**
 * The model's text without a greeting ("Dear DED team," on its own line or
 * leading the first sentence) or anything from a sign-off line ("Best
 * regards,") on: otherwise the greeting joins the first sentence and the
 * whole sentence is dropped as a greeting.
 */
export function stripLetter(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const end = lines.findIndex((l) => /^\s*(?:(?:best|kind|warm)\s+)?(?:regards|wishes)\b|^\s*(?:sincerely|cheers|thanks),?\s*$/i.test(l));
  return (end >= 0 ? lines.slice(0, end) : lines)
    .join("\n")
    .replace(/^\s*(?:dear|hi|hello|greetings)\b[^,\n!]{0,60}[,!]\s*/i, "")
    .trim();
}

/** Kept sentences as one paragraph: first letter capitalised, at most `max` characters. */
function paragraphOf(kept: string[], max = 1200): string {
  if (kept.length) kept[0] = kept[0].replace(CONNECTOR, "").replace(/^[a-z]/, (ch) => ch.toUpperCase());
  const out = kept.join(" ").replace(/\s+/g, " ").trim();
  return out.length > max ? out.slice(0, max).replace(/\s+\S*$/, "") : out;
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

// ---------------------------------------------------------------------------
// Sprint report cover email

const COVER_PROMPT = [
  "You write two or three sentences for the email a software delivery team sends their client with a sprint report.",
  "The email already says the report is attached, greets the client and signs off. Write only the middle: the highlights, in plain words.",
  "- Say what we delivered, grouped into one or two themes in business terms, then what the next sprint will focus on.",
  "- Under 60 words, one paragraph, plain text: no headings, lists or markdown.",
  "Rules:",
  "- Use only the facts given. Do not invent features, reasons or problems.",
  "- Write no numbers, percentages, dates, prices or money.",
  "- Do not name people. Do not say whether everything was finished, carried over, on time or late: the report covers that.",
  '- Write as the team ("we"), in clear, friendly, professional English.',
  "Example. Delivered: Login screen; Password reset; Profile page. Next sprint work: Payment gateway; Refunds.",
  "Answer: This sprint we delivered the account basics, so people can now sign in, reset their password and manage their profile. Next sprint we will focus on payments, starting with the payment gateway and refunds.",
].join("\n");

const COVER_PLAN_PROMPT = [
  "You write two or three sentences for the email a software delivery team sends their client with the plan for a sprint that is about to start.",
  "The email already says the plan is attached, greets the client and signs off. Write only the middle: what the sprint will focus on, in plain words.",
  "- Start from the sprint goal if there is one, then group the main work into one or two themes in business terms.",
  "- Under 60 words, one paragraph, plain text: no headings, lists or markdown.",
  "Rules:",
  "- Use only the facts given. Do not invent features, reasons or problems.",
  "- Write no numbers, percentages, dates, prices or money. Do not name people or promise dates.",
  '- Write as the team ("we"), in clear, friendly, professional English.',
].join("\n");

const COVER_NEXT_PROMPT = [
  "You write one or two sentences for the email a software delivery team sends their client with a sprint report. Nothing in this sprint is completed yet.",
  "The email already says the report is attached, greets the client and signs off. Write only what the next sprint will focus on, in plain words, grouped into one or two themes.",
  "If there is no next sprint, write one sentence saying the next steps are being planned.",
  "Rules: use only the facts given; do not describe any work as done or delivered; no numbers, dates, money or people; under 45 words; plain text.",
  '- Write as the team ("we").',
].join("\n");

/** The cover email for a sprint report (or a sprint plan, for a sprint that hasn't started). */
export function sprintCoverEmail(f: SprintNoteFacts, ctx: EmailContext, meetingLink = ""): ClientEmail {
  const kind = noteKind(f);
  const facts = sprintNoteFactsText(f);
  const known = factNumbers(facts);
  const link = /^https?:\/\//i.test(meetingLink.trim()) ? meetingLink.trim() : "";
  const subject = `${ctx.projectName}: ${f.sprintName} ${kind === "plan" ? "plan" : "report"}`;
  const intro =
    kind === "plan"
      ? `Please find attached the plan for ${f.sprintName} of ${ctx.projectName}.`
      : `Please find attached the ${f.sprintName} report for ${ctx.projectName}${f.closed ? "" : " (the sprint is still running)"}.`;
  return {
    subject,
    compose: (paragraph) => assemble(ctx, [intro, paragraph, link && `Sprint review meeting: ${link}`, "Please let us know if you have any questions or feedback."]),
    paragraph: {
      messages: [
        {
          role: "system",
          content: kind === "plan" ? COVER_PLAN_PROMPT : kind === "next" ? COVER_NEXT_PROMPT : COVER_PROMPT,
        },
        { role: "user", content: facts },
      ],
      clean: (text) => {
        // The note's own checks (money, carry-over, status claims, labels), as one paragraph…
        const sentences = toSentences(cleanSprintNote(stripLetter(text).replace(/\n\s*\n/g, "\n"), kind));
        const seen = new Set<string>();
        // …then what the email already says, and any number that isn't a sprint's own.
        return paragraphOf(
          sentences.filter((s) => {
            if (GREETING.test(s) || APOLOGY.test(s) || !numbersIn(s).every(known)) return false;
            const key = sentenceKey(s);
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
          }),
          700,
        );
      },
      looksOk: (text) => looksLikeNote(text) && wordCount(text) <= 90,
      maxTokens: 200,
    },
  };
}

// ---------------------------------------------------------------------------
// UAT sign-off request

const listJoin = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "Release 1.2 — Beta" stays; "All releases" reads "all releases" mid-sentence. */
const scopeText = (scope: string) => (/^all\b/i.test(scope) ? scope.charAt(0).toLowerCase() + scope.slice(1) : scope);

/** Every case run, none failed or blocked, and no Critical or High defect open: ready to ask for sign-off outright. */
export const uatReadyForSignoff = (f: UatNoteFacts) =>
  f.cases.total > 0 && f.cases.notRun === 0 && f.cases.failed === 0 && f.cases.blocked === 0 && !f.openDefects.some((d) => d.severity === "Critical" || d.severity === "High");

/** The UAT counts in a sentence, by code: "Of the 20 test cases, 14 passed, 2 failed, 1 is blocked and 3 have not been run yet." */
export function uatCountsSentence(f: UatNoteFacts): string {
  const c = f.cases;
  const parts = [
    c.passed ? `${c.passed} passed` : "",
    c.failed ? `${c.failed} failed` : "",
    c.blocked ? `${c.blocked} ${c.blocked === 1 ? "is" : "are"} blocked` : "",
    c.notRun ? `${c.notRun} ${c.notRun === 1 ? "has" : "have"} not been run yet` : "",
  ].filter(Boolean);
  const open = f.openDefects.length + f.omitted.openDefects;
  const severities = f.openBySeverity.split(", ").filter(Boolean);
  const defects = !open
    ? "There are no open defects."
    : severities.length === 1
      ? `${severities[0]} ${open === 1 ? "defect is" : "defects are"} still open.`
      : `${plural(open, "defect is", "defects are")} still open (${f.openBySeverity}).`;
  const counts = c.passed === c.total ? `All ${plural(c.total, "test case")} passed.` : `Of the ${plural(c.total, "test case")}, ${listJoin(parts)}.`;
  return `${counts} ${defects}`;
}

/** The sign-off request for a UAT report's scope. Null when there are no test cases to report on. */
export function uatSignoffEmail(f: UatNoteFacts, ctx: EmailContext): ClientEmail | null {
  if (f.cases.total === 0) return null;
  const scope = scopeText(f.scope);
  const ready = uatReadyForSignoff(f);
  const intro = `Please find attached the UAT report for ${scope} of ${ctx.projectName}. ${uatCountsSentence(f)}`;
  const ask = ready
    ? `Could you review the report and reply to confirm sign-off for ${scope}?${f.openDefects.length ? " The open defects are listed in the report." : ""}`
    : `If you're happy to sign off ${scope} with these as known issues, please reply to confirm. Otherwise we'll ask again once they're resolved.`;
  const subject = `${ctx.projectName}: UAT sign-off for ${scope}`;
  const compose = (paragraph: string) => assemble(ctx, [intro, paragraph, ask]);
  // Not ready: the model explains what's open, with the UAT report note's prompt and checks.
  // Ready, code says it all (asked to explain one Low defect, a 3B model invented its fix date).
  if (ready || !uatNoteNeeded(f)) return { subject, compose };
  return {
    subject,
    compose,
    paragraph: {
      messages: uatNoteMessages(f),
      clean: (text) => paragraphOf(toSentences(cleanUatNote(stripLetter(text), f)).filter((s) => !GREETING.test(s) && !APOLOGY.test(s))),
      looksOk: (text) => looksLikeUatNote(text, f),
      maxTokens: 260,
    },
  };
}

// ---------------------------------------------------------------------------
// Milestone delay notice

export type DelayFacts = {
  milestone: string;
  planned: Date;
  forecast: Date;
  /** The PM's words: why it moved (required) and what we're doing about it (optional). */
  reason: string;
  action: string;
};

const DAY = 24 * 60 * 60 * 1000;
/** "14 days" or, for whole weeks from two up, "2 weeks". */
export function slipText(planned: Date, forecast: Date): string {
  const days = Math.round((forecast.getTime() - planned.getTime()) / DAY);
  return days >= 14 && days % 7 === 0 ? plural(days / 7, "week") : plural(days, "day");
}
const fmt = (d: Date) => fmtReportDate(d.toISOString());

const significant = (s: string) => (s.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 4);
const FILLER = new Set("that this with have been were from they their which while will would there these those into also milestone".split(" "));

export const DELAY_PROMPT = [
  "You write the middle paragraph of an email from a software delivery team to their client about a milestone that has moved.",
  "The email already says which milestone moved and its old and new dates, apologises, and signs off. Write only the middle.",
  'Write one paragraph of 2 to 4 short sentences, as the team ("we"), in clear, calm, professional English:',
  "- Why it moved, using only the reason given.",
  "- What we are doing about it, using only the steps given (if any are given).",
  "Rules:",
  "- Use only the facts given. Do not invent causes, people, dates or numbers.",
  "- Do not repeat the dates. Do not apologise: the email already does.",
  "- Do not promise anything the facts don't say, and do not blame anyone by name.",
  "- No money. No greeting, sign-off, headings, lists or markdown.",
  "Example facts:",
  "Milestone: Phase 1 MVP",
  "Reason: the payment vendor's sandbox arrived 10 days late, so payment testing could not start",
  "What we are doing: moved two developers onto payments and are testing the other modules in parallel",
  "Example answer:",
  "The payment vendor's test sandbox reached us 10 days later than planned, so we could not start testing payments on time. To make up ground, we have moved two developers onto the payment work and are testing the other modules in parallel.",
].join("\n");

/** The facts as the model reads them; also the reference for the number check. */
export function delayFactsText(f: DelayFacts): string {
  return [`Milestone: ${f.milestone}`, `Reason: ${f.reason.trim()}`, ...(f.action.trim() ? [`What we are doing: ${f.action.trim()}`] : [])].join("\n");
}

const MONTH =
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\b\d{1,2}\/\d{1,2}\b/gi;
// "…, to ensure all milestones are met." trimmed off a sentence: the step stays, the promise goes.
const PURPOSE = /,?\s+(?:so as |in order )?to (?:ensure|meet|make sure|keep)\b[^.!?]*\b(?:milestones?|deadlines?|schedule|dates?|met|on time|on track)\b[^.!?]*(?=[.!?]["')\]]?$)/i;
// A delayed milestone isn't "on schedule"; promises the PM didn't make.
const PROMISE =
  /\bon (?:schedule|track|time)\b|\bguarantee|\bwill not happen again\b|\bwon't happen again\b|\bno further delays?\b|\bdefinitely\b|\bwithout fail\b|\bensure (?:that )?(?:this|it) (?:never|does not)\b/i;
// The model talking about its instructions.
const META = /\bthe facts\b|\b(?:were|was|are|is) (?:not )?(?:given|provided|mentioned)\b/i;
// Saying nothing is being done ("no immediate steps", "not making any changes"): when the PM gave no steps, the email says we'll keep them updated.
const NO_ACTION = /\bno (?:immediate |further |other )?(?:steps|actions?|changes)\b|\bnot (?:making|taking) any\b|\bnothing (?:we can|to) do\b/i;
const LABEL = /^(?:milestone|reason|what we are doing|answer|facts|paragraph)\s*:\s*/i;

/**
 * The model's paragraph, made safe for the email: markdown and labels
 * removed; any sentence dropped if it greets, signs off or apologises (the
 * email does), names a month or date the PM's words don't (the email states
 * the dates), has a number that isn't in the PM's words, names a currency,
 * promises more than the PM did (or calls it on schedule), says nothing is
 * being done, talks about its instructions, or shares too few words with
 * what the PM wrote (an invented step); repeats removed.
 */
export function cleanDelayParagraph(text: string, f: DelayFacts): string {
  const facts = delayFactsText(f);
  const pmWords = new Set(significant(`${f.reason} ${f.action}`));
  // A sentence must share some words with what the PM wrote: with no steps given, a 3B model invented them.
  const fromPm = (s: string) => {
    const w = significant(s).filter((x) => !FILLER.has(x));
    return w.length === 0 || w.filter((x) => pmWords.has(x)).length / w.length >= 0.25;
  };
  const known = factNumbers(facts);
  const factMonths = new Set((facts.match(MONTH) ?? []).map((m) => m.toLowerCase().slice(0, 3)));
  const seen = new Set<string>();
  return paragraphOf(
    toSentences(stripLetter(text), LABEL)
      .map((s) => s.replace(PURPOSE, ""))
      .filter((s) => {
        // Money only by currency: the model never sees an amount, and a number not in the PM's words goes anyway.
        if (GREETING.test(s) || APOLOGY.test(s) || PROMISE.test(s) || META.test(s) || NO_ACTION.test(s) || mentionsCurrency(s)) return false;
        if ((s.match(MONTH) ?? []).some((m) => !factMonths.has(m.toLowerCase().slice(0, 3)))) return false;
        if (!numbersIn(s).every(known) || !fromPm(s)) return false;
        const key = sentenceKey(s);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
  );
}

/** Reads as a paragraph, and gives the PM's reason (a third of its longer words at least); else one more try. */
export function looksLikeDelayParagraph(text: string, f: DelayFacts): boolean {
  if (wordCount(text) < 12 || !/[.!?]["')\]]?$/.test(text.trim())) return false;
  const reason = Array.from(new Set(significant(f.reason)));
  const lower = text.toLowerCase();
  return reason.length === 0 || reason.filter((w) => lower.includes(w)).length >= Math.ceil(reason.length / 3);
}

/** Only a milestone that isn't done and whose forecast is later than its plan gets a delay notice. */
export const delayed = (m: { plannedDate: Date | null; forecastDate: Date | null; done: boolean }) =>
  !m.done && !!m.plannedDate && !!m.forecastDate && m.forecastDate.getTime() - m.plannedDate.getTime() >= DAY;

export function delayNoticeEmail(f: DelayFacts, ctx: EmailContext): ClientEmail {
  const intro = `We're writing to let you know that ${f.milestone} for ${ctx.projectName} will now be delivered on ${fmt(f.forecast)}, ${slipText(f.planned, f.forecast)} later than the planned ${fmt(f.planned)}.`;
  return {
    subject: `${ctx.projectName}: ${f.milestone} moves to ${fmt(f.forecast)}`,
    compose: (paragraph) =>
      assemble(ctx, [
        intro,
        paragraph,
        `${f.action.trim() ? "" : "We'll keep you updated on progress. "}We're sorry for the change. Please let us know if you'd like to talk it through, or if it affects your plans.`,
      ]),
    paragraph: {
      messages: [
        {
          role: "system",
          content: f.action.trim()
            ? DELAY_PROMPT
            : `${DELAY_PROMPT}\nNo steps are given this time: write 1 or 2 sentences on why it moved only, and say nothing about what we are doing.`,
        },
        { role: "user", content: `Facts:\n${delayFactsText(f)}` },
      ],
      clean: (text) => cleanDelayParagraph(text, f),
      looksOk: (text) => looksLikeDelayParagraph(text, f),
      maxTokens: 220,
    },
  };
}
