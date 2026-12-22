import { describe, expect, it } from "vitest";
import { STANDARD_CHECKS, formOf, newlyFailed, parseCodeReview, participantsText, readReviewForm, reviewFlags, type ReviewForm } from "./code-review-core";
import { buildCodeReviewTemplate } from "./code-review-template";

const today = "2026-12-22";
const form = (over: Partial<ReviewForm> = {}, answers: Record<string, string> = {}, comments: Record<string, string> = {}): ReviewForm => ({
  pullRequest: "https://github.com/team/tour-app/pull/12",
  branch: "feature/quiz -> develop",
  author: "Dev One",
  reviewers: "Lead Two, Senior Three",
  reviewType: "Final",
  reviewedOn: "2026-12-20",
  checks: STANDARD_CHECKS.map((c) => ({ key: c.key, value: answers[c.key] ?? (c.required ? "YES" : ""), comment: comments[c.key] ?? "" })),
  ...over,
});

describe("readReviewForm", () => {
  it("turns the form into a review the rest of the portal reads like an upload", () => {
    const r = readReviewForm(form({}, { errors: "NO", "unit-tests": "40%", security: "n/a" }, { errors: "Two async calls swallow errors" }), today);
    expect(r.participants).toBe("Author: Dev One; Reviewers: Lead Two, Senior Three");
    expect(r.reviewedOn).toBe("2026-12-20");
    expect(r.checks).toHaveLength(STANDARD_CHECKS.length);
    expect(r.checks.find((c) => c.key === "errors")).toMatchObject({ answer: "NO", value: "NO", required: true, comment: "Two async calls swallow errors" });
    expect(r.checks.find((c) => c.key === "unit-tests")).toMatchObject({ answer: "PERCENT", value: "40%" });
    expect(r.checks.find((c) => c.key === "security")).toMatchObject({ answer: "NA", value: "N/A" });
    expect(r.checks.find((c) => c.key === "tagging")).toMatchObject({ answer: "BLANK", value: "" });
    // A clean form leaves nothing to look at but the blank Recommended checks.
    expect(reviewFlags(readReviewForm(form(), today))).toEqual([]);
  });

  it("asks for what a reviewer must give", () => {
    const fails = (f: ReviewForm) => () => readReviewForm(f, today);
    expect(fails(form({ reviewedOn: "" }))).toThrow(/date of the review/);
    expect(fails(form({ reviewedOn: "2026-02-30" }))).toThrow(/date of the review/);
    expect(fails(form({ reviewedOn: "2026-12-23" }))).toThrow(/future/);
    expect(fails(form({ pullRequest: " ", branch: "" }))).toThrow(/pull request/);
    expect(fails(form({ author: "" }))).toThrow(/author/);
    expect(fails(form({ reviewers: "none" }))).toThrow(/at least one reviewer/);
    expect(fails(form({ reviewType: "Maybe" }))).toThrow(/Draft or Final/);
    expect(fails(form({}, { requirements: "", dry: "" }))).toThrow(/Answer every Required check \(N\/A if it doesn't apply\): Requirements met, No repeated code\./);
    expect(fails(form({}, { performance: "NO" }))).toThrow(/Say what's wrong for each failed Required check: Performance\./);
    expect(fails(form({}, { requirements: "Partly" }))).toThrow(/YES, NO or N\/A/);
    // A percentage only where coverage is asked, and never over 100.
    expect(fails(form({}, { requirements: "50%" }))).toThrow(/YES, NO or N\/A/);
    expect(fails(form({}, { "unit-tests": "140%" }))).toThrow(/YES, NO or N\/A/);
    expect(fails({ ...form(), checks: [{ key: "own-check", value: "YES", comment: "" }] })).toThrow(/doesn't know/);
    expect(fails(form({ author: "x".repeat(151) }))).toThrow(/too long/);
  });

  it("accepts a branch alone, and a failed Recommended check without a comment", () => {
    expect(readReviewForm(form({ pullRequest: "" }, { tagging: "NO" }), today).pullRequest).toBe("");
  });
});

describe("formOf, participantsText and newlyFailed", () => {
  it("gives a saved review back as the form", () => {
    const f = form({}, { errors: "NO", "unit-tests": "40%" }, { errors: "Swallowed errors" });
    const back = formOf(readReviewForm(f, today));
    expect(back).toEqual({ ...f, checks: f.checks.map((c) => ({ ...c })) });
  });

  it("drops answers the form can't show and checks it doesn't have", () => {
    const back = formOf({ reviewedOn: null, participants: "Author: A", branch: "b", pullRequest: "", reviewType: "Pending sign-off", checks: [{ ...STANDARD_CHECKS[0], answer: "OTHER", value: "Partly", comment: "c" }] });
    expect(back).toMatchObject({ reviewedOn: "", reviewType: "", author: "A", reviewers: "" });
    expect(back.checks[0]).toEqual({ key: "requirements", value: "", comment: "c" });
    expect(back.checks).toHaveLength(STANDARD_CHECKS.length);
  });

  it("writes participants the way the sheet does", () => {
    expect(participantsText(" Dev One ", "Lead Two;Senior Three, ")).toBe("Author: Dev One; Reviewers: Lead Two, Senior Three");
  });

  it("names only the Required checks an edit newly fails", () => {
    const before = readReviewForm(form({}, { errors: "NO" }, { errors: "x" }), today).checks;
    const now = readReviewForm(form({}, { errors: "NO", dry: "NO", tagging: "NO" }, { errors: "x", dry: "y" }), today).checks;
    expect(newlyFailed(before, now).map((c) => c.key)).toEqual(["dry"]);
  });
});

describe("the filled Excel copy", () => {
  it("reads back as the same review", () => {
    const facts = readReviewForm(form({}, { errors: "NO", "unit-tests": "40%" }, { errors: "Two async calls swallow errors\nand one log line is missing", formatting: "Ran the formatter" }), today);
    const parsed = parseCodeReview(buildCodeReviewTemplate({ projectName: "Tour App", date: "2026-12-20", review: facts }));
    expect(parsed.projectName).toBe("Tour App");
    const { projectName, ...rest } = parsed;
    void projectName;
    expect(rest).toEqual(facts);
  });
});
