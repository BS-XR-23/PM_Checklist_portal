import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  STANDARD_CHECKS,
  commentDoubtsYes,
  countChecks,
  failedRequired,
  latestReviews,
  mentionedRelease,
  otherProject,
  parseCodeReview,
  pullRequestKey,
  pullRequestLabel,
  readAnswer,
  readParticipants,
  readReason,
  releaseReviewState,
  reviewFlags,
  type ReviewCheck,
} from "./code-review-core";
import { buildCodeReviewTemplate } from "./code-review-template";

type Fill = { answers?: Record<string, string | number>; comments?: Record<string, string>; head?: Record<string, string | number>; edit?: (s: XLSX.WorkSheet) => void };

/** The blank sheet, filled in the way a reviewer would, then saved again. */
function filled({ answers = {}, comments = {}, head = {}, edit }: Fill = {}): Buffer {
  const book = XLSX.read(buildCodeReviewTemplate({ projectName: "Demo Tour", date: "2026-10-07" }));
  const s = book.Sheets[book.SheetNames[0]];
  const put = (ref: string, v: string | number) => (s[ref] = typeof v === "number" ? { t: "n", v, z: "0%" } : { t: "s", v });
  const header: Record<string, string | number> = { D2: "feature/x -> main", D3: "#12 Add the lobby", B4: "Author: Writer One; Reviewers: Reviewer Two", D4: "Peer review", ...head };
  for (const [ref, v] of Object.entries(header)) put(ref, v);
  let row = 7;
  for (const c of STANDARD_CHECKS) {
    put(`D${row}`, answers[c.key] ?? "YES");
    if (comments[c.key]) put(`E${row}`, comments[c.key]);
    row += c.key === "formatting" ? 3 : 1;
  }
  edit?.(s);
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
const read = (f?: Fill) => parseCodeReview(filled(f));
const checkOf = (checks: ReviewCheck[], key: string) => checks.find((c) => c.key === key)!;

describe("reading a filled checklist", () => {
  it("reads the header, every check and the answers", () => {
    const r = read({ answers: { readable: "NO", "unit-tests": 0.1, "integration-tests": 0 }, comments: { readable: "Three classes are too long." } });
    expect(r).toMatchObject({ projectName: "Demo Tour", reviewedOn: "2026-10-07", branch: "feature/x -> main", pullRequest: "#12 Add the lobby", reviewType: "Peer review" });
    expect(r.checks.map((c) => c.key)).toEqual(STANDARD_CHECKS.map((c) => c.key));
    expect(checkOf(r.checks, "readable")).toMatchObject({ answer: "NO", required: true, comment: "Three classes are too long." });
    expect(checkOf(r.checks, "unit-tests")).toMatchObject({ answer: "PERCENT", value: "10%", required: false });
    expect(checkOf(r.checks, "integration-tests")).toMatchObject({ answer: "NO", value: "0%" });
    expect(failedRequired(r.checks).map((c) => c.key)).toEqual(["readable"]);
    expect(countChecks(r.checks)).toEqual({ total: 15, passed: 12, failedRequired: 1, failedRecommended: 1 });
  });

  it("joins the comments beside a merged check, and names a merged feature on each of its checks", () => {
    const r = read({ comments: { formatting: "Consistent braces." }, edit: (s) => (s.E14 = { t: "s", v: "Two files use tabs." }) });
    expect(checkOf(r.checks, "formatting").comment).toBe("Consistent braces.\nTwo files use tabs.");
    expect(checkOf(r.checks, "comments").feature).toBe("Maintainability & Best Practices");
  });

  it("finds the table when rows were added above it, columns moved and the wording changed", () => {
    const rows = [
      ["Our team's review"],
      [],
      ["Pull Request", "https://github.com/acme/tour/pull/12", "Date", "7/10/2026"],
      ["No", "Feature", "Checklist", "Review Status", "Preference", "Review Comment"],
      [1, "Performance", "Optimize the code: DB query, looping, conditions, proper data type", "no", "Required", "Slow query"],
      [2, "Ours", "Works offline?", "Yes", "Required", ""],
      [3, "Ours", "Works offline?", "No", "Recommended", ""],
    ];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Feature", "Checklist", "Parameter"]]), "Guide Line");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Review");
    const r = parseCodeReview(XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer);
    expect(r.reviewedOn).toBe("2026-10-07");
    expect(r.checks.map((c) => [c.key, c.answer, c.required])).toEqual([
      ["performance", "NO", true],
      ["own-works-offline", "YES", true],
      ["own-works-offline-2", "NO", false],
    ]);
  });

  it("keeps a standard check Required when the sheet was changed to Recommended", () => {
    const r = read({ answers: { errors: "NO" }, edit: (s) => (s.C11 = { t: "s", v: "Recommended" }) });
    expect(checkOf(r.checks, "errors").required).toBe(true);
    expect(failedRequired(r.checks)).toHaveLength(1);
  });

  it("reads a date typed into Excel as a date", () => {
    expect(read({ edit: (s) => (s.B3 = { t: "n", v: 46302, z: "yyyy-mm-dd" }) }).reviewedOn).toBe("2026-10-07");
  });

  it("doesn't take the next label for an empty header value", () => {
    const r = read({ edit: (s) => { delete s.B3; delete s.D2; } });
    expect(r.reviewedOn).toBeNull();
    expect(r.branch).toBe("");
  });

  it("refuses other files, and a checklist nobody filled in", () => {
    const other = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(other, XLSX.utils.aoa_to_sheet([["Task", "Owner"], ["A", "B"]]), "Tasks");
    expect(() => parseCodeReview(XLSX.write(other, { type: "buffer", bookType: "xlsx" }) as Buffer)).toThrow(/isn't the BS23 code review checklist/);
    expect(() => parseCodeReview(buildCodeReviewTemplate({ projectName: "Demo", date: "2026-10-07" }))).toThrow(/No check in this sheet has an answer/);
  });
});

describe("answers", () => {
  it.each([
    ["YES", "YES"], ["yes ", "YES"], ["Y", "YES"], ["No", "NO"], ["0%", "NO"], ["0.0 %", "NO"], ["10%", "PERCENT"], ["N/A", "NA"], ["na", "NA"], ["", "BLANK"], ["-", "BLANK"], ["Partly", "OTHER"], ["0.1", "OTHER"],
  ])("%s is %s", (text, answer) => expect(readAnswer(text).answer).toBe(answer));
});

describe("participants", () => {
  it.each([
    ["Author: A B; Reviewers: C D, E F", "A B", ["C D", "E F"]],
    ["Author: A B; Reviewers: none recorded", "A B", []],
    ["Author: ; Reviewers: ", null, []],
    ["Reviewer: C D and E F | Author: A-B", "A-B", ["C D", "E F"]],
    ["Author: A B Reviewer: C D", "A B", ["C D"]],
    ["A B, C D", null, []],
    ["", null, []],
  ])("%s", (text, author, reviewers) => expect(readParticipants(text)).toEqual({ author, reviewers }));
});

describe("which pull request it is", () => {
  const key = (pullRequest: string, branch = "") => pullRequestKey({ pullRequest, branch });
  it("reads numbers and links", () => {
    expect(key("#1 Release: template refactor (refactor → main)")).toBe("#1");
    expect(key("PR-7")).toBe("#7");
    expect(key("Pull request 7")).toBe("#7");
    expect(key("MR !7")).toBe("#7");
    expect(key("7")).toBe("#7");
    expect(key("https://github.com/Acme/Tour/pull/12")).toBe("acme/tour#12");
    expect(key("https://gitlab.com/group/acme/tour/-/merge_requests/3")).toBe("acme/tour#3");
  });
  it("falls back to the words, then the branch, then nothing", () => {
    expect(key("Lobby rework 2")).toBe("lobby rework 2");
    expect(key("N/A", "feature/x -> main")).toBe("feature x main");
    expect(key("", "")).toBeNull();
  });
  it("has a short name", () => {
    expect(pullRequestLabel({ pullRequest: "https://github.com/acme/tour/pull/12", branch: "" })).toBe("tour#12");
    expect(pullRequestLabel({ pullRequest: "#12 Lobby", branch: "" })).toBe("#12");
    expect(pullRequestLabel({ pullRequest: "", branch: "" })).toBe("No pull request");
  });
});

describe("a YES whose comment says otherwise", () => {
  it.each([
    "Needs reviewer: the description lists the work; no linked issue.",
    "It is a PR. Merged without an approving review recorded.",
    "Checked by hand. Unit tests are missing",
    "Error messages are not logged",
    "Partly done",
    "Impact confirmed only by play-tests",
  ])("doubts: %s", (c) => expect(commentDoubtsYes(c)).toBe(true));
  it.each([
    "No duplicated blocks found in the reviewed diff.",
    "Comments explain why, not what; no commented-out blocks found.",
    "No per-frame lookups or allocations found.",
    "0 failed checks, 0 secrets.",
    "No missing logs. Nothing pending.",
    "73 of 100 commits are descriptive; the rest are branch merges.",
    "Merge commit is in release tag v0.0.1.",
    "",
  ])("trusts: %s", (c) => expect(commentDoubtsYes(c)).toBe(false));
});

describe("what to look at", () => {
  it("says nothing about a complete review", () => expect(reviewFlags(read())).toEqual([]));

  it("names each problem", () => {
    const flags = reviewFlags(
      read({
        head: { B4: "Author: Writer One; Reviewers: none recorded", D4: "Draft: AI-assisted, pending human sign-off" },
        answers: { readable: "NO", dry: "", errors: "Partly" },
        comments: { "pull-request": "Merged without an approving review." },
      })
    ).join("\n");
    expect(flags).toContain("No reviewer is recorded");
    expect(flags).toContain("isn't signed off");
    expect(flags).toContain("1 Required check has no answer: No repeated code.");
    expect(flags).toContain('Not a clear YES or NO: Errors handled and logged ("Partly")');
    expect(flags).toContain("the comment suggests otherwise: Pull or merge request.");
    expect(flags).toContain("NO or N/A without a comment: Readable code");
  });

  it("notices a check taken out of the sheet, an AI reviewer and an author who reviewed it alone", () => {
    expect(reviewFlags(read({ edit: (s) => { for (const c of "ABCDE") delete s[`${c}16`]; } })).join()).toContain("1 standard check is not in the sheet: Performance.");
    expect(reviewFlags(read({ head: { B4: "Author: Writer One; Reviewers: Copilot" } })).join()).toContain("only reviewer is an AI tool");
    expect(reviewFlags(read({ head: { B4: "Author: Writer One; Reviewers: writer one" } })).join()).toContain("author is the only reviewer");
  });

  it("spots a sheet for another project", () => {
    expect(otherProject("Smart Induction Tour", "Smart Tour (Phase 2)")).toBe(false);
    expect(otherProject("Insurance App", "Smart Tour")).toBe(true);
    expect(otherProject("", "Smart Tour")).toBe(false);
  });
});

describe("the release it mentions", () => {
  const releases = [{ version: "v0.0.1" }, { version: "0.0.10" }, { version: "1.2" }, { version: "2" }];
  const mentions = (c: string) => mentionedRelease(read({ comments: { tagging: c } }), releases)?.version ?? null;
  it("finds exactly one", () => {
    expect(mentions("Merge commit is in release tag v0.0.1.")).toBe("v0.0.1");
    expect(mentions("Tag 0.0.10")).toBe("0.0.10");
  });
  it("doesn't guess", () => {
    expect(mentions("In v0.0.1 and 1.2")).toBeNull();
    expect(mentions("Tag 1.2.3, 2 commits")).toBeNull();
  });
});

describe("releases", () => {
  const at = (d: number) => new Date(Date.UTC(2026, 11, d));
  it("counts the newest upload of each pull request", () => {
    const rows = [
      { id: "a", prKey: "#1", createdAt: at(1) },
      { id: "b", prKey: "#1", createdAt: at(3) },
      { id: "c", prKey: "#2", createdAt: at(2) },
    ];
    expect(latestReviews(rows).map((r) => r.id)).toEqual(["b", "c"]);
  });
  it("needs a reason for every failing review", () => {
    const ok = { id: "ok", checks: read().checks };
    const bad = { id: "bad", checks: read({ answers: { errors: "NO", readable: "NO", tagging: "NO" } }).checks };
    const reason = { text: "Fixed in 1.1", by: "PM", at: "", reviewIds: ["bad"] };
    expect(releaseReviewState([ok], null)).toEqual({ failing: [], failed: 0, needsReason: false });
    expect(releaseReviewState([ok, bad], null)).toEqual({ failing: ["bad"], failed: 2, needsReason: true });
    expect(releaseReviewState([ok, bad], reason).needsReason).toBe(false);
    expect(releaseReviewState([bad, { ...bad, id: "newer" }], reason).needsReason).toBe(true);
  });
  it("ignores a stored reason it can't read", () => {
    expect(readReason(null)).toBeNull();
    expect(readReason({ text: "x" })).toBeNull();
  });
});
