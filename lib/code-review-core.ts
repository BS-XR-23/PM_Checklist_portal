// BS23's code review checklist (Excel): the standard checks, reading a filled
// sheet, and what a review means for its release. Pure (no DB), tested in
// code-review-core.test.ts. The blank sheet is lib/code-review-template.ts;
// saving is lib/code-reviews.ts.

import * as XLSX from "xlsx";
import { parseDateCell } from "@/lib/register-import";
import { readWorkbook } from "@/lib/upload-rows";
import { UserError } from "@/lib/user-error";

export type StandardCheck = { key: string; feature: string; question: string; short: string; required: boolean };

const check = (feature: string, required: boolean, key: string, short: string, question: string): StandardCheck => ({ key, feature, question, short, required });

/** In the sheet's order. `short` is how the portal names a check in lists and action items. */
export const STANDARD_CHECKS: StandardCheck[] = [
  check("Requirements & Functionality", true, "requirements", "Requirements met", "Have the requirements been met? The new feature will not negatively impact existing functionality"),
  check("Maintainability & Best Practices", true, "readable", "Readable code, naming and length", "Is the code easy to read, proper naming convention followed and code method/class not too long?"),
  check("Maintainability & Best Practices", true, "dry", "No repeated code", "Is the code not repeated (DRY Principle) and followed single responsibility principle?"),
  check("Maintainability & Best Practices", true, "configurable", "Configurable parameters", "Relevant Parameters are configurable? (Arch)"),
  check("Maintainability & Best Practices", true, "errors", "Errors handled and logged", "Are different errors handled correctly? Are errors and warnings logged?"),
  check("Maintainability & Best Practices", true, "comments", "Meaningful comments", "Add meaningful Comments and avoid unnecessary comments?"),
  check("Code Formatting", true, "formatting", "Code formatting", "Is the code formatted correctly? Unnecessary whitespace removed? Same formatting throughout the code base. Code is fitted to the monitor screen? Properly Aligned?"),
  check("Performance", true, "performance", "Performance", "Optimize code- DB query, Looping, Conditions, Proper data type"),
  check("Version Controlling", true, "branches", "Environment and feature branches", "Maintain environment and feature branch"),
  check("Version Controlling", true, "commits", "Proper commit messages", "Proper commit message"),
  check("Version Controlling", true, "pull-request", "Pull or merge request", "Pull/merge request"),
  check("Version Controlling", false, "tagging", "Tagging", "Use tagging"),
  check("Testing", false, "unit-tests", "Unit test coverage", "Unit test code coverage"),
  check("Testing", false, "integration-tests", "Integration test coverage", "Integration test feature coverage"),
  check("Security", false, "security", "Security analysis", "Use Sonarlint and security vulnerability analysis tool"),
];

/** OTHER is an answer the portal can't read as yes or no, such as "Partly". */
export type Answer = "YES" | "NO" | "NA" | "PERCENT" | "OTHER" | "BLANK";
export type ReviewCheck = { key: string; feature: string; question: string; short: string; required: boolean; answer: Answer; value: string; comment: string };

export type ParsedReview = {
  projectName: string;
  /** yyyy-mm-dd, or null when the sheet has none the portal can read. */
  reviewedOn: string | null;
  participants: string;
  branch: string;
  pullRequest: string;
  reviewType: string;
  checks: ReviewCheck[];
};

/** What's kept on the saved review. */
export type ReviewFacts = Omit<ParsedReview, "projectName">;

const MAX_CHECKS = 100;
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const words = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 2));

// ---------------------------------------------------------------------------
// Reading the sheet
// ---------------------------------------------------------------------------

export function readAnswer(cell: string): { answer: Answer; value: string } {
  const value = cell.trim();
  const v = value.toLowerCase().replace(/[.!]+$/, "");
  if (!v || v === "-" || v === "—") return { answer: "BLANK", value: "" };
  if (/^(yes|y|pass|passed|ok|done|✓|✔)$/.test(v)) return { answer: "YES", value: "YES" };
  if (/^(no|n|fail|failed|✗|✘|x)$/.test(v)) return { answer: "NO", value: "NO" };
  if (/^(n\/?a|not applicable)$/.test(v)) return { answer: "NA", value: "N/A" };
  const pct = /^(\d+(?:\.\d+)?)\s*%$/.exec(v);
  if (pct) return { answer: Number(pct[1]) === 0 ? "NO" : "PERCENT", value: `${Number(pct[1])}%` };
  return { answer: "OTHER", value: cut(value, 60) };
}

type Grid = { text: (r: number, c: number) => string; date: (r: number, c: number) => string | null; rows: number; cols: number };

function gridOf(sheet: XLSX.WorkSheet): Grid {
  const range = XLSX.utils.decode_range(sheet["!ref"] ?? "A1");
  const at = (r: number, c: number) => sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
  const text = (r: number, c: number) => {
    const cell = at(r, c);
    if (!cell || cell.v === undefined || cell.v === null || cell.t === "e") return "";
    if (cell.t === "n" && typeof cell.v === "number" && String(cell.z ?? "").includes("%")) return `${Math.round(cell.v * 1000) / 10}%`;
    if (cell.t === "b") return cell.v ? "YES" : "NO";
    return String(cell.v).replace(/\r\n?/g, "\n").trim();
  };
  return {
    text,
    date: (r, c) => parseDateCell(text(r, c)),
    // A sheet someone formatted to the last row still ends where its content does.
    rows: Math.min(range.e.r + 1, 1000),
    cols: Math.min(range.e.c + 1, 30),
  };
}

type Columns = { row: number; feature: number; question: number; preference: number; answer: number; comment: number };

/** The heading row. The Guide Line tab has a Checklist column too, but no Review Status. */
function findColumns(g: Grid): Columns | null {
  for (let r = 0; r < Math.min(g.rows, 40); r++) {
    const heads = Array.from({ length: g.cols }, (_, c) => norm(g.text(r, c)));
    const find = (...names: string[]) => heads.findIndex((h) => names.includes(h));
    const question = find("checklist", "checklist item", "check");
    const answer = find("review status", "status", "answer");
    if (question >= 0 && answer >= 0) return { row: r, question, answer, feature: find("feature", "category", "area"), preference: find("preference", "priority"), comment: find("review comment", "review comments", "comment", "comments", "remarks") };
  }
  return null;
}

/** The value beside a label above the table: "Pull Request | #12 …". */
function headerCell(g: Grid, before: number, labels: string[]): { r: number; c: number } | null {
  for (let r = 0; r < before; r++) {
    for (let c = 0; c < g.cols; c++) {
      if (!labels.includes(norm(g.text(r, c)))) continue;
      for (let v = c + 1; v < g.cols; v++) if (g.text(r, v)) return HEADER_LABELS.has(norm(g.text(r, v))) ? null : { r, c: v };
      return null;
    }
  }
  return null;
}
const LABELS = {
  project: ["project name", "project"],
  date: ["date", "review date"],
  participants: ["participants", "participant"],
  branch: ["git branch", "branch"],
  pullRequest: ["pull request", "merge request", "pull merge request", "pr"],
  type: ["review type", "type"],
};
const HEADER_LABELS = new Set(Object.values(LABELS).flat());

/** The standard check a question is, allowing for rewording and fixed typos. */
function matchStandard(question: string, used: Set<string>): StandardCheck | null {
  const q = words(question);
  if (!q.size) return null;
  let best: { check: StandardCheck; score: number } | null = null;
  for (const s of STANDARD_CHECKS) {
    if (used.has(s.key)) continue;
    const sw = words(s.question);
    const shared = [...q].filter((w) => sw.has(w)).length;
    const score = shared / Math.max(q.size, sw.size);
    if (score >= 0.6 && (!best || score > best.score)) best = { check: s, score };
  }
  return best?.check ?? null;
}

const NOT_THE_SHEET = "This isn't the BS23 code review checklist: no sheet in it has Checklist and Review Status columns. Download the blank checklist and fill that in.";

export function parseCodeReview(buffer: ArrayBuffer | Buffer): ParsedReview {
  let book: XLSX.WorkBook;
  try {
    book = readWorkbook(buffer, { cellNF: true });
  } catch {
    throw new UserError("Couldn't open that file. If it has a password, remove it, then save it as .xlsx and upload it again.");
  }
  for (const name of book.SheetNames) {
    const g = gridOf(book.Sheets[name]);
    const cols = findColumns(g);
    if (cols) return readSheet(g, cols);
  }
  throw new UserError(NOT_THE_SHEET);
}

function readSheet(g: Grid, cols: Columns): ParsedReview {
  const header = (labels: string[]) => {
    const at = headerCell(g, cols.row, labels);
    return at ? cut(g.text(at.r, at.c), 300) : "";
  };
  const dateAt = headerCell(g, cols.row, LABELS.date);
  const cell = (r: number, c: number) => (c < 0 ? "" : g.text(r, c));

  const checks: ReviewCheck[] = [];
  const used = new Set<string>();
  let feature = "";
  for (let r = cols.row + 1; r < g.rows && checks.length < MAX_CHECKS; r++) {
    const question = cell(r, cols.question);
    const comment = cell(r, cols.comment);
    // A merged check has its other comments on the rows below it.
    if (!question) {
      const last = checks[checks.length - 1];
      if (last && comment) last.comment = cut(last.comment ? `${last.comment}\n${comment}` : comment, 2000);
      continue;
    }
    feature = cell(r, cols.feature) || feature;
    const std = matchStandard(question, used);
    const says = norm(cell(r, cols.preference));
    let key = std?.key ?? `own-${norm(question).replace(/ /g, "-").slice(0, 60)}`;
    while (used.has(key)) key += "-2";
    used.add(key);
    checks.push({
      key,
      feature: std?.feature ?? cut(feature.replace(/\s+/g, " "), 80),
      question: cut(question.replace(/\s+/g, " "), 400),
      short: std?.short ?? cut(question.replace(/\s+/g, " "), 60),
      // A standard Required check stays Required, whatever the sheet was changed to.
      required: std?.required || says === "required",
      ...readAnswer(cell(r, cols.answer)),
      comment: cut(comment, 2000),
    });
  }
  if (!checks.length) throw new UserError(NOT_THE_SHEET);
  if (checks.every((c) => c.answer === "BLANK")) throw new UserError("No check in this sheet has an answer yet. Fill in the Review Status column first.");
  return {
    projectName: header(LABELS.project),
    reviewedOn: dateAt ? g.date(dateAt.r, dateAt.c) : null,
    participants: header(LABELS.participants),
    branch: header(LABELS.branch),
    pullRequest: header(LABELS.pullRequest),
    reviewType: header(LABELS.type),
    checks,
  };
}

// ---------------------------------------------------------------------------
// Whose review, and of what
// ---------------------------------------------------------------------------

const NOBODY = /^(none|nil|n\/?a|tbd|tba|no one|nobody|not|no|pending|unassigned|-)\b/i;
const NOT_A_PERSON = /\b(ai|bot|copilot|claude|chatgpt|gpt|gemini|coderabbit|sonar\w*)\b/i;

/** "Author: A; Reviewers: B, C" → who wrote it and who reviewed it. */
export function readParticipants(text: string): { author: string | null; reviewers: string[] } {
  const part = (label: string) => new RegExp(`\\b${label}s?\\s*[:\\-–]\\s*([^;|\\n]*?)(?=\\s*(?:;|\\||\\n|$|\\b(?:author|reviewer)s?\\s*[:\\-–]))`, "i").exec(text)?.[1].trim() ?? "";
  const author = part("author");
  const reviewers = part("reviewer")
    .split(/,|&|\band\b/i)
    .map((s) => s.trim())
    .filter((s) => s && !NOBODY.test(s));
  return { author: author && !NOBODY.test(author) ? author : null, reviewers };
}

/**
 * What makes two reviews reviews of the same pull request, so a later one
 * replaces an earlier one. A full link includes the repository; "#12" doesn't.
 * null: the sheet names neither a pull request nor a branch.
 */
export function pullRequestKey(r: { pullRequest: string; branch: string }): string | null {
  const text = r.pullRequest.trim();
  const url = /([\w.-]+\/[\w.-]+)\/(?:-\/)?(?:pull|pulls|pull-requests|merge_requests|pullrequest)\/(\d+)/i.exec(text);
  if (url) return `${url[1].toLowerCase()}#${url[2]}`.slice(0, 120);
  const number = /(?:#|!|\b(?:pr|mr|pull request|merge request)[\s\-#!]*)(\d+)/i.exec(text) ?? /^(\d+)$/.exec(text);
  if (number) return `#${number[1]}`;
  const name = norm(NOBODY.test(text) ? "" : text) || norm(r.branch);
  return name ? name.slice(0, 120) : null;
}

/** A short name for lists: "#12", or the first words of whatever the sheet says. */
export function pullRequestLabel(r: { pullRequest: string; branch: string }): string {
  const key = pullRequestKey(r);
  if (!key) return "No pull request";
  return key.includes("#") ? key.replace(/^.*\//, "") : cut(r.pullRequest || r.branch, 40);
}

export const pullRequestUrl = (text: string): string | null => /https?:\/\/[^\s)>\]]+/i.exec(text)?.[0] ?? null;

// ---------------------------------------------------------------------------
// What the review says
// ---------------------------------------------------------------------------

export const failedRequired = (checks: ReviewCheck[]) => checks.filter((c) => c.required && c.answer === "NO");

export function countChecks(checks: ReviewCheck[]) {
  const is = (a: Answer) => checks.filter((c) => c.answer === a).length;
  return { total: checks.length, passed: is("YES"), failedRequired: failedRequired(checks).length, failedRecommended: is("NO") - failedRequired(checks).length };
}

const DOUBT = [
  /\bneeds? (a |an |to be |more )?(reviewer|review|check|work|fix|confirm|test|refactor)/,
  /\bwithout (an? |any )?(\w+ )?(approv|review|test|sign)/,
  /\bnot (yet |fully |presently |currently |all )?(been )?(done|implemented|tested|verified|confirmed|met|reviewed|approved|followed|handled|logged|present|covered|checked|configurable|complete|completed|available|linked)\b/,
  /\b(pending|missing|tbd|todo|to do|partly|partial|partially|incomplete|unverified|unconfirmed)\b/,
  /\bto be (done|confirmed|checked|fixed|added|reviewed)\b/,
  /\bno (linked|approving|approval|reviewer|evidence)\b/,
  /\b(could not|couldn't|cannot|can't|unable to|fails|failing|failed)\b/,
  /\bconfirmed only\b/,
];
// "No missing logs", "0 failed": the words are there to say there are none.
const NONE_OF_IT = /\b(no|none|nothing|zero|0|without)\s+(\w+\s+){0,2}(pending|missing|todo|failed|failing|incomplete|partial|unverified)\b/g;

/** Whether a comment takes back its YES: "Merged without an approving review". */
export function commentDoubtsYes(comment: string): boolean {
  return comment
    .toLowerCase()
    .split(/[.;\n]+(?:\s|$)|;/)
    .map((clause) => clause.replace(NONE_OF_IT, " "))
    .some((clause) => DOUBT.some((d) => d.test(clause)));
}

const list = (checks: { short: string }[]) => checks.map((c) => c.short).join(", ");
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What someone should look at before trusting the review. None of these is a failed check. */
export function reviewFlags(r: ReviewFacts): string[] {
  const flags: string[] = [];
  const { author, reviewers } = readParticipants(r.participants);
  const people = reviewers.filter((p) => !NOT_A_PERSON.test(p));
  if (!reviewers.length) flags.push('No reviewer is recorded. Write "Author: …; Reviewers: …" under Participants.');
  else if (!people.length) flags.push("The only reviewer is an AI tool. A person should review it too.");
  else if (author && people.every((p) => norm(p) === norm(author))) flags.push("The author is the only reviewer.");
  if (/\b(draft|pending|unsigned|not signed|in progress|wip)\b/i.test(r.reviewType)) flags.push(`The review isn't signed off: its type is "${r.reviewType}".`);
  if (!r.pullRequest) flags.push(r.branch ? "No pull request is recorded, so reviews are matched by branch." : "No pull request or branch is recorded, so a later review can't replace this one.");
  if (!r.reviewedOn) flags.push("The review has no date the portal can read.");

  const blank = r.checks.filter((c) => c.required && c.answer === "BLANK");
  if (blank.length) flags.push(`${count(blank.length, "Required check has", "Required checks have")} no answer: ${list(blank)}.`);
  const unclear = r.checks.filter((c) => c.answer === "OTHER");
  if (unclear.length) flags.push(`Not a clear YES or NO: ${unclear.map((c) => `${c.short} ("${c.value}")`).join(", ")}.`);
  const removed = STANDARD_CHECKS.filter((s) => !r.checks.some((c) => c.key === s.key));
  if (removed.length) flags.push(`${count(removed.length, "standard check is", "standard checks are")} not in the sheet: ${list(removed)}.`);
  const doubtful = r.checks.filter((c) => c.answer === "YES" && commentDoubtsYes(c.comment));
  if (doubtful.length) flags.push(`Answered YES, but the comment suggests otherwise: ${list(doubtful)}.`);
  const unexplained = r.checks.filter((c) => !c.comment && ((c.answer === "NO" && c.required) || (c.answer === "NA" && c.required)));
  if (unexplained.length) flags.push(`NO or N/A without a comment: ${list(unexplained)}.`);
  return flags;
}

/** The sheet names a project that shares no word with this one: probably the wrong file. */
export function otherProject(sheetName: string, projectName: string): boolean {
  const a = words(sheetName);
  const b = words(projectName);
  return a.size > 0 && b.size > 0 && ![...a].some((w) => b.has(w));
}

/** The one release whose version the sheet mentions ("in release tag v0.0.1"), if exactly one is. */
export function mentionedRelease<T extends { version: string }>(r: ReviewFacts, releases: T[]): T | null {
  const text = [r.pullRequest, r.branch, ...r.checks.map((c) => c.comment)].join("\n").toLowerCase();
  const hits = releases.filter(({ version }) => {
    const v = version.trim().toLowerCase().replace(/^v(?=\d)/, "");
    // "1.2" isn't a mention of 1.2.3 or 11.2; a bare "2" could be anything.
    if (!/[.\-_]/.test(v)) return false;
    return new RegExp(`(?<![\\w.])v?${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w|\\.\\d)`).test(text);
  });
  return hits.length === 1 ? hits[0] : null;
}

// ---------------------------------------------------------------------------
// Releases
// ---------------------------------------------------------------------------

/** The newest upload for each pull request. `reviews` in any order. */
export function latestReviews<T extends { prKey: string; createdAt: Date }>(reviews: T[]): T[] {
  const latest = new Map<string, T>();
  for (const r of reviews) {
    const seen = latest.get(r.prKey);
    if (!seen || r.createdAt > seen.createdAt) latest.set(r.prKey, r);
  }
  return [...latest.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** Why a release goes out with failed Required checks, and the reviews that reason was written about. */
export type ReleaseReason = { text: string; by: string; at: string; reviewIds: string[] };

export function readReason(value: unknown): ReleaseReason | null {
  const v = value as Partial<ReleaseReason> | null;
  return v && typeof v === "object" && typeof v.text === "string" && Array.isArray(v.reviewIds) ? { text: v.text, by: String(v.by ?? ""), at: String(v.at ?? ""), reviewIds: v.reviewIds.map(String) } : null;
}

/**
 * Failed Required checks warn; they don't block. Approving the release needs a
 * written reason that covers each failing review, so a new failing review asks again.
 */
export function releaseReviewState(latest: { id: string; checks: ReviewCheck[] }[], reason: ReleaseReason | null): { failing: string[]; failed: number; needsReason: boolean } {
  const failing = latest.filter((r) => failedRequired(r.checks).length > 0);
  return {
    failing: failing.map((r) => r.id),
    failed: failing.reduce((n, r) => n + failedRequired(r.checks).length, 0),
    needsReason: failing.some((r) => !reason?.reviewIds.includes(r.id)),
  };
}

// ---------------------------------------------------------------------------
// Action items
// ---------------------------------------------------------------------------

/** ActionItem.autoKey for one check of one pull request: a second failure reuses the same item. */
export const reviewActionPrefix = (prKey: string) => `code-review:${prKey}:`;
export const reviewActionKey = (prKey: string, checkKey: string) => `${reviewActionPrefix(prKey)}${checkKey}`;

// ---------------------------------------------------------------------------
// Filling the checklist in the portal
// ---------------------------------------------------------------------------

export const REVIEW_TYPES = ["Draft", "Final"] as const;
/** Checks that take a coverage percentage as well as YES, NO or N/A. */
export const PERCENT_CHECKS: readonly string[] = ["unit-tests", "integration-tests"];

/** The portal's form: the sheet's header, and an answer and comment per standard check. */
export type ReviewForm = {
  pullRequest: string;
  branch: string;
  author: string;
  reviewers: string;
  reviewType: string;
  /** yyyy-mm-dd */
  reviewedOn: string;
  checks: { key: string; value: string; comment: string }[];
};

/** What the form writes under Participants, so the sheet and an upload read the same. */
export const participantsText = (author: string, reviewers: string) =>
  `Author: ${author.trim()}; Reviewers: ${reviewers
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(", ")}`;

const FORM_VALUE = /^(YES|NO|N\/A)$/;
const PERCENT_VALUE = /^(\d{1,3}(?:\.\d)?)%$/;

/**
 * The form as a review, checked the way a careful reviewer would fill the
 * sheet: a date (not in the future), the pull request or at least the branch,
 * the author and a reviewer, every Required check answered, and a comment
 * saying what's wrong for each failed Required check (it becomes the action
 * item's note). `today` is yyyy-mm-dd. Throws a UserError naming what's missing.
 */
export function readReviewForm(form: ReviewForm, today: string): ReviewFacts {
  const text = (v: unknown, max: number, what: string) => {
    const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
    if (s.length > max) throw new UserError(`${what} is too long (at most ${max} characters).`);
    return s;
  };
  const pullRequest = text(form.pullRequest, 300, "The pull request");
  const branch = text(form.branch, 300, "The branch");
  const author = text(form.author, 150, "The author");
  const reviewers = text(form.reviewers, 300, "The reviewers");
  const reviewType = text(form.reviewType, 20, "The review type");
  const reviewedOn = typeof form.reviewedOn === "string" ? form.reviewedOn.trim() : "";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewedOn) || Number.isNaN(Date.parse(`${reviewedOn}T00:00:00Z`)) || new Date(`${reviewedOn}T00:00:00Z`).toISOString().slice(0, 10) !== reviewedOn)
    throw new UserError("Give the date of the review.");
  if (reviewedOn > today) throw new UserError("The review date can't be in the future.");
  if (!pullRequest && !branch) throw new UserError("Give the pull request (its link or number), or at least the branch.");
  if (!author) throw new UserError("Name the author of the code.");
  if (!readParticipants(participantsText(author, reviewers)).reviewers.length) throw new UserError("Name at least one reviewer.");
  if (!(REVIEW_TYPES as readonly string[]).includes(reviewType)) throw new UserError("Choose Draft or Final as the review type.");

  const given = new Map<string, { value: string; comment: string }>();
  for (const c of Array.isArray(form.checks) ? form.checks : []) {
    if (!STANDARD_CHECKS.some((s) => s.key === c?.key)) throw new UserError("The form has a check the portal doesn't know. Reload the page.");
    const value = typeof c.value === "string" ? c.value.trim().toUpperCase() : "";
    const pct = PERCENT_VALUE.exec(value);
    if (value && !FORM_VALUE.test(value) && !(pct && PERCENT_CHECKS.includes(c.key) && Number(pct[1]) <= 100)) throw new UserError("Answer each check with YES, NO or N/A (or a percentage for test coverage).");
    given.set(c.key, { value, comment: text(c.comment, 2000, "A comment") });
  }
  const checks: ReviewCheck[] = STANDARD_CHECKS.map((s) => {
    const g = given.get(s.key);
    return { ...s, ...readAnswer(g?.value ?? ""), comment: g?.comment ?? "" };
  });
  const unanswered = checks.filter((c) => c.required && c.answer === "BLANK");
  if (unanswered.length) throw new UserError(`Answer every Required check (N/A if it doesn't apply): ${list(unanswered)}.`);
  const unexplained = failedRequired(checks).filter((c) => !c.comment);
  if (unexplained.length) throw new UserError(`Say what's wrong for each failed Required check: ${list(unexplained)}.`);
  return { reviewedOn, participants: participantsText(author, reviewers), branch, pullRequest, reviewType, checks };
}

/** A saved review back in the form, for editing. Checks the form doesn't have are left out. */
export function formOf(r: ReviewFacts): ReviewForm {
  const { author, reviewers } = readParticipants(r.participants);
  return {
    pullRequest: r.pullRequest,
    branch: r.branch,
    author: author ?? "",
    reviewers: reviewers.join(", "),
    reviewType: (REVIEW_TYPES as readonly string[]).includes(r.reviewType) ? r.reviewType : "",
    reviewedOn: r.reviewedOn ?? "",
    checks: STANDARD_CHECKS.map((s) => {
      const c = r.checks.find((x) => x.key === s.key);
      return { key: s.key, value: c && c.answer !== "BLANK" && c.answer !== "OTHER" ? c.value : "", comment: c?.comment ?? "" };
    }),
  };
}

/** The Required checks that fail in `now` but didn't in `before`: an edit reopens only those items. */
export const newlyFailed = (before: ReviewCheck[], now: ReviewCheck[]) => failedRequired(now).filter((c) => !failedRequired(before).some((b) => b.key === c.key));
