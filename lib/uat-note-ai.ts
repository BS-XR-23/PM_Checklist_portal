import { UAT_DEFECT_SEVERITIES } from "@/lib/constants";
import { fmtReportDate } from "@/lib/sprint-report";
import { mentionsCurrency } from "@/lib/sprint-note-ai";
import { summarizeUat, type UatReportData } from "@/lib/uat-report";
import { factNumbers, numbersIn, sentenceKey, toSentences } from "@/lib/ai-text";

// The UAT report's "blockers and risks" note, drafted by the in-browser
// model (plan section 8, item 4). Code works out every number and picks the
// facts; the model only turns them into 2-4 plain sentences; code then drops
// any sentence with a number or date that isn't in the facts, money, or a
// prediction about sign-off. The PM edits the note before making the
// report. Pure and browser-safe — tested in uat-note-ai.test.ts.

export type UatNoteDefect = { code: string | null; title: string; severity: string; status: string; fixDue: string | null };

export type UatNoteFacts = {
  scope: string;
  signoff: string;
  cases: { total: number; passed: number; failed: number; blocked: number; notRun: number; passRate: number | null };
  /** Open defects per severity, most severe first: "1 Critical, 2 Medium". */
  openBySeverity: string;
  /** Open defects, most severe first; no owners (the client reads this). */
  openDefects: UatNoteDefect[];
  blockedCases: string[];
  failedCases: string[];
  omitted: { openDefects: number; blockedCases: number; failedCases: number };
};

/** Items per list sent to the model: enough for a paragraph, small enough for a 4k context. */
export const MAX_NOTE_ITEMS = 15;

const CLOSED = new Set(["Closed", "Rejected"]);
const SEVERITY_RANK = new Map<string, number>([...UAT_DEFECT_SEVERITIES].reverse().map((s, i) => [s, i]));
const named = (code: string | null, title: string) => (code ? `${code} ${title}` : title);

export function toUatNoteFacts(d: UatReportData, max = MAX_NOTE_ITEMS): UatNoteFacts {
  const s = summarizeUat(d);
  const open: UatNoteDefect[] = d.defects
    .filter((x) => !CLOSED.has(x.status))
    .sort((a, b) => (SEVERITY_RANK.get(a.severity) ?? 9) - (SEVERITY_RANK.get(b.severity) ?? 9))
    .map((x) => ({ code: x.code, title: x.title, severity: x.severity, status: x.status, fixDue: x.targetFixDate ? fmtReportDate(x.targetFixDate) : null }));
  const blocked = d.cases.filter((c) => c.status === "BLOCKED").map((c) => named(c.code, c.title));
  const failed = d.cases.filter((c) => c.status === "FAILED").map((c) => named(c.code, c.title));
  const openCount = (sev: string) => open.filter((x) => x.severity === sev).length;
  return {
    scope: d.scope,
    signoff: d.signoffs.length ? d.signoffs.map((x) => `${x.release}: ${x.status}`).join("; ") : "none recorded",
    cases: {
      total: s.total,
      passed: s.byStatus.PASSED,
      failed: s.byStatus.FAILED,
      blocked: s.byStatus.BLOCKED,
      notRun: s.byStatus.NOT_STARTED + s.byStatus.IN_PROGRESS,
      passRate: s.passRate,
    },
    openBySeverity: [...UAT_DEFECT_SEVERITIES]
      .reverse()
      .filter((sev) => openCount(sev))
      .map((sev) => `${openCount(sev)} ${sev}`)
      .join(", "),
    openDefects: open.slice(0, max),
    blockedCases: blocked.slice(0, max),
    failedCases: failed.slice(0, max),
    omitted: { openDefects: Math.max(0, open.length - max), blockedCases: Math.max(0, blocked.length - max), failedCases: Math.max(0, failed.length - max) },
  };
}

/** Nothing open, failed, blocked or still to run: no blockers or risks to write about. */
export const uatNoteNeeded = (f: UatNoteFacts) => f.openDefects.length > 0 || f.cases.blocked > 0 || f.cases.failed > 0 || f.cases.notRun > 0;

export const UAT_NOTE_PROMPT = [
  "You write the \"blockers and risks\" note of a UAT (user acceptance testing) report that goes to the client.",
  "Use only the facts given. Write one paragraph of 2 to 4 short sentences, in plain words, as the delivery team (\"we\").",
  "- First say what stands between this release and sign-off: the most severe open defects and any blocked cases, by name.",
  "- Then the main risk, if any: cases not run yet, or failed cases waiting for a fix and a retest.",
  "- Give each severity (Critical, High, Medium, Low) and each count exactly as the facts give them.",
  "- Give a fix date only if the facts give one, written exactly as given.",
  "- Do not invent causes, people, dates or numbers. Do not say when sign-off will happen.",
  "- No money. No headings, lists or markdown.",
].join("\n");

// A worked example, as an earlier turn of the chat: written inside the
// instructions, the browser's model copied its shape onto real facts ("a fix
// is due …", "the case … is blocked" for a case that had failed).
const EXAMPLE_FACTS = [
  "Facts:",
  "Scope: Release 2.0",
  "Sign-off: 2.0: Pending",
  "Test cases written: 20",
  "- Passed: 14",
  "- Failed: 2",
  "- Blocked: 1",
  "- Not run yet: 3",
  "Open defects: 2 (1 High, 1 Low), most severe first:",
  "- D1 Card payment fails after a declined card. Severity: High. Status: Open. Fix due 18 Dec 2026.",
  "- D2 Typo on the receipt page. Severity: Low. Status: Fixed.",
  "Blocked cases: 1",
  "- U7 Pay with a saved card",
  "Failed cases: 2",
  "- U3 Pay with a new card",
  "- U9 Download the receipt",
].join("\n");
const EXAMPLE_ANSWER =
  "Sign-off is waiting on one High defect, D1: card payment fails after a declined card, and a fix is due on 18 Dec 2026. Until it is fixed, the case \"Pay with a saved card\" is blocked and \"Pay with a new card\" has to be retested. Three cases have not been run yet, so we will run them alongside the retest.";

const more = (n: number) => (n > 0 ? [`- …and ${n} more`] : []);
const defectLine = (x: UatNoteDefect) => `- ${named(x.code, x.title)}. Severity: ${x.severity}. Status: ${x.status}.${x.fixDue ? ` Fix due ${x.fixDue}.` : ""}`;

/** The facts as the model reads them, one figure per line; also the reference for the number check in cleanUatNote. */
export function uatNoteFactsText(f: UatNoteFacts): string {
  const c = f.cases;
  const openTotal = f.openDefects.length + f.omitted.openDefects;
  // Only the counts that aren't zero: "0 not run yet" came back as "no cases have been not run yet".
  const counts = (
    [
      [c.passed, "Passed"],
      [c.failed, "Failed"],
      [c.blocked, "Blocked"],
      [c.notRun, "Not run yet"],
    ] as const
  )
    .filter(([n]) => n)
    .map(([n, what]) => `- ${what}: ${n}`);
  const lines = [`Scope: ${f.scope}`, `Sign-off: ${f.signoff}`, `Test cases written: ${c.total}`, ...counts];
  if (c.passRate !== null) lines.push(`Pass rate: ${c.passRate}% of cases run`);
  lines.push(openTotal ? `Open defects: ${openTotal} (${f.openBySeverity}), most severe first:` : "Open defects: none");
  lines.push(...f.openDefects.map(defectLine), ...more(f.omitted.openDefects));
  if (f.blockedCases.length) lines.push(`Blocked cases: ${c.blocked}`, ...f.blockedCases.map((x) => `- ${x}`), ...more(f.omitted.blockedCases));
  if (f.failedCases.length) lines.push(`Failed cases: ${c.failed}`, ...f.failedCases.map((x) => `- ${x}`), ...more(f.omitted.failedCases));
  return lines.join("\n");
}

export function uatNoteMessages(f: UatNoteFacts): { role: "system" | "user" | "assistant"; content: string }[] {
  return [
    { role: "system", content: UAT_NOTE_PROMPT },
    { role: "user", content: EXAMPLE_FACTS },
    { role: "assistant", content: EXAMPLE_ANSWER },
    { role: "user", content: `Facts:\n${uatNoteFactsText(f)}` },
  ];
}

// When sign-off will happen, or that testing is on track: the PM's call, not the model's.
const PREDICTION =
  /\bsign-?off\b[^.!?]{0,50}\b(?:will (?:be|happen|follow)|is expected|expected|by (?:next|the end)|soon|shortly|on track)\b|\bready for sign-?off\b|\bon (?:time|track|schedule)\b|\bahead of schedule\b|\bbehind schedule\b/i;
// "All cases passed / have been completed": the summary line states the counts; a 3B model claimed this with none run.
const ALL_DONE = /\ball (?:the )?(?:test )?cases\b[^.!?]{0,25}\b(?:passed|completed|done|run|executed|finished)\b|\bfully tested\b/i;
// A severity the open defects don't have (a 3B model called two High defects "critical").
const CRITICAL = /\bcritical\b/i;
const HIGH = /\bhigh[- ]severity\b|\bhigh (?:defects?|issues?|bugs?)\b/i;
// A fact label echoed back ("Scope: Release 2.0.").
const LABEL = /^(?:scope|sign-?off|test cases(?: written)?|pass rate|open defects[^:]*|blocked cases|failed cases|facts|answer|note|blockers(?: and risks)?)\s*:/i;
// Talk about the facts themselves ("No fix dates are provided"), not about
// testing; and a made-up reason sign-off waits ("no release has reached the
// required standards", "pending as none have been recorded"): the report
// states the sign-off status itself.
const META = /\b(?:are|is|were|was) (?:not )?(?:provided|given|listed|mentioned)\b|\bno fix dates?\b|\bdates? (?:is |are )?(?:not )?(?:provided|given)\b|\bthe facts\b|\brequired (?:standards?|pass rate|quality)\b|\bsign-?offs?\b[^.!?]{0,60}\b(?:recorded|marked|no release|none have|for any release|been completed)\b|\brecorded for sign-?off\b/i;
// Cases still to run, said without a number ("the remaining cases have not been run").
const NOT_RUN = /\bnot (?:yet )?(?:been )?(?:run|tested|executed)\b|\buntested\b|\bremaining (?:test )?cases\b/i;
// A fix date when no open defect has one ("and a fix is due as soon as
// possible"): the clause goes, the rest of the sentence stays.
const FIX_DUE = /,?\s*(?:(?:and|with|so|but)\s+)?(?:(?:has|have|had|having)\s+)?(?:a|the) fix(?:\s+(?:is|was))?\s+(?:due|expected|planned|scheduled|coming)\b[^.!?;]*/i;
// A leading connector left dangling when the sentence before it was dropped.
const CONNECTOR = /^(?:additionally|also|moreover|furthermore|in addition),\s*/i;
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
// "3 cases have not been run", "two high-severity open defects": a count, up to two words, then what's counted.
const COUNT = new RegExp(`\\b(\\d+|${WORDS.join("|")})\\s+((?:[a-z-]+\\s+){0,2}?)(defects?|issues?|bugs?|(?:test )?cases?)\\b([^.!?]{0,40})`, "gi");
const SEVERITY_WORD = /\b(critical|high|medium|low)\b/i;

/**
 * Every count of defects or cases in a sentence matches the facts: "two
 * high-severity defects" the open High count, "three cases have not been
 * run" the cases not run, and so on. A 3B model got these wrong (five not
 * run became three; no defects became ten).
 */
function countsMatch(s: string, f: UatNoteFacts): boolean {
  const c = f.cases;
  const bySeverity = new Map(
    f.openBySeverity
      .split(", ")
      .filter(Boolean)
      .map((x) => {
        const [n, sev] = x.split(" ");
        return [sev.toLowerCase(), Number(n)] as const;
      })
  );
  const openTotal = f.openDefects.length + f.omitted.openDefects;
  const severityCounts = Array.from(bySeverity.values());
  const re = new RegExp(COUNT.source, "gi");
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const n = /^\d/.test(m[1]) ? Number(m[1]) : WORDS.indexOf(m[1].toLowerCase());
    const around = `${m[2]} ${m[4]}`.toLowerCase();
    if (/^(?:defects?|issues?|bugs?)$/i.test(m[3])) {
      const sev = m[2].match(SEVERITY_WORD)?.[1]?.toLowerCase();
      if (n !== (sev ? bySeverity.get(sev) ?? 0 : openTotal) && !(sev === undefined && severityCounts.includes(n))) return false;
    } else {
      const expected = /not (?:yet )?(?:been )?(?:run|tested|executed)|untested|remaining|still to/.test(around)
        ? c.notRun
        : /blocked/.test(around)
          ? c.blocked
          : /fail/.test(around)
            ? c.failed
            : /pass/.test(around)
              ? c.passed
              : null;
      if (expected !== null ? n !== expected : ![c.total, c.passed, c.failed, c.blocked, c.notRun].includes(n)) return false;
    }
  }
  return true;
}

const caseName = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();
const QUOTED = /["“]([^"”]{3,120}?)[,.]?["”]/g;

/**
 * A sentence that calls a case blocked names a blocked case, and one that
 * calls a case failed or due a retest names a failed case. A 3B model
 * called a failed case blocked. Cases are found by their title (with or
 * without code) or by a quoted name; a sentence naming no case passes.
 */
function caseStatesMatch(s: string, f: UatNoteFacts): boolean {
  const lower = caseName(s);
  // Each case by its full name and, if it starts with a code ("U7 Pay …"), without it.
  const forms = (x: string) => [caseName(x), caseName(x.replace(/^\S*\d\S*\s+(?=\S)/, ""))];
  const blocked = f.blockedCases.flatMap(forms);
  const failed = f.failedCases.flatMap(forms);
  const quoted: string[] = [];
  const re = new RegExp(QUOTED.source, "g");
  for (let m = re.exec(s); m; m = re.exec(s)) quoted.push(caseName(m[1]));
  const named = new Set([...quoted, ...[...blocked, ...failed].filter((t) => lower.includes(t))]);
  if (!named.size) return true;
  const isIn = (list: string[]) => Array.from(named).some((n) => list.includes(n));
  if (/\bblocked\b/.test(lower) && !isIn(blocked)) return false;
  if (/\b(?:fail(?:s|ed|ing)?|retest(?:ed|ing)?|re-test(?:ed)?)\b/.test(lower) && !isIn(failed)) return false;
  return true;
}

/**
 * The model's text, made safe to drop into the note: markdown, lists and
 * labels removed; any sentence dropped if it names a currency, predicts
 * sign-off, claims every case passed or ran, names a severity no open
 * defect has, talks about the facts, counts defects or cases differently
 * from the facts, or has any other number (date, amount, percentage) that
 * isn't in them (a rounded percentage is fine; codes like "D2" aren't
 * numbers); repeats removed; one paragraph, at most 1,500 characters.
 */
export function cleanUatNote(text: string, f: UatNoteFacts): string {
  const anyFixDue = f.openDefects.some((x) => x.fixDue);
  const knownNumber = factNumbers(uatNoteFactsText(f));
  const hasOpen = (severity: string) => f.openDefects.some((x) => x.severity === severity);
  const wrongSeverity = (s: string) => (CRITICAL.test(s) && !hasOpen("Critical")) || (HIGH.test(s) && !hasOpen("High"));
  const sentences = toSentences(text, LABEL).map((s) => (anyFixDue ? s : s.replace(FIX_DUE, "")));
  const seen = new Set<string>();
  const kept = sentences.filter((s) => {
    if (mentionsCurrency(s) || PREDICTION.test(s) || ALL_DONE.test(s) || META.test(s) || wrongSeverity(s)) return false;
    if (!numbersIn(s).every(knownNumber) || !countsMatch(s, f)) return false;
    if (f.cases.notRun === 0 && NOT_RUN.test(s)) return false;
    if (!caseStatesMatch(s, f)) return false;
    const key = sentenceKey(s);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (kept.length) kept[0] = kept[0].replace(CONNECTOR, "").replace(/^[a-z]/, (ch) => ch.toUpperCase());
  const out = kept.join(" ").replace(/\s+/g, " ").trim();
  return out.length > 1500 ? out.slice(0, 1500).replace(/\s+\S*$/, "") : out;
}

const significant = (title: string) => title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);

/**
 * Reads as a paragraph, not a list of defect titles, and still names the
 * top blocker (the most severe Critical or High defect, else the first
 * blocked case): cleanUatNote drops a sentence that got a count or a
 * severity wrong, and that is often the first one. The page retries once
 * when this is false.
 */
export function looksLikeUatNote(text: string, f?: UatNoteFacts): boolean {
  const words = text.split(/\s+/).filter(Boolean).length;
  const commas = (text.match(/,/g) ?? []).length;
  if (!(words >= 8 && commas / words < 0.2 && /[.!?]["')\]]?$/.test(text.trim()))) return false;
  if (!f) return true;
  const top = f.openDefects.find((x) => x.severity === "Critical" || x.severity === "High");
  const name = top ? { code: top.code, title: top.title } : f.blockedCases[0] ? { code: null, title: f.blockedCases[0] } : null;
  if (!name) return true;
  const lower = text.toLowerCase();
  if (name.code && new RegExp(`\\b${name.code.replace(/[^A-Za-z0-9-]/g, "")}\\b`, "i").test(text)) return true;
  const key = significant(name.title);
  return key.length === 0 || key.filter((w) => lower.includes(w)).length >= Math.ceil(key.length / 2);
}
