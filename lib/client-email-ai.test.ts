import { describe, expect, it } from "vitest";
import { cleanDelayParagraph, delayed, stripLetter, delayNoticeEmail, greeting, looksLikeDelayParagraph, slipText, sprintCoverEmail, uatCountsSentence, uatReadyForSignoff, uatSignoffEmail, type DelayFacts } from "./client-email-ai";
import type { SprintNoteFacts } from "./sprint-note-ai";
import type { UatNoteFacts } from "./uat-note-ai";

const ctx = { projectName: "Smart Induction", client: "DED", sender: "Local PM" };

const sprint: SprintNoteFacts = {
  projectName: "Smart Induction",
  sprintName: "Sprint 6",
  goal: "Tour ready for the demo",
  planOnly: false,
  closed: true,
  completed: [
    { title: "Avatar lip sync", milestone: null },
    { title: "Load 12 quiz questions", milestone: null },
  ],
  next: { name: "Sprint 7", goal: null, tasks: ["Leaderboard"] },
  omitted: { completed: 0, next: 0 },
};

const uat: UatNoteFacts = {
  scope: "Release 1.0 — MVP",
  signoff: "1.0: Pending",
  cases: { total: 24, passed: 18, failed: 2, blocked: 1, notRun: 3, passRate: 86 },
  openBySeverity: "1 High, 2 Low",
  openDefects: [
    { code: "D4", title: "Tour freezes in Arabic", severity: "High", status: "Open", fixDue: "18 Dec 2026" },
    { code: "D7", title: "Subtitle overlaps the menu", severity: "Low", status: "Open", fixDue: null },
    { code: "D8", title: "Typo", severity: "Low", status: "Fixed", fixDue: null },
  ],
  blockedCases: ["U12 Switch language"],
  failedCases: ["U9 Play Arabic tour", "U15 Subtitles"],
  omitted: { openDefects: 0, blockedCases: 0, failedCases: 0 },
};
const passed: UatNoteFacts = {
  ...uat,
  scope: "All releases",
  cases: { total: 24, passed: 24, failed: 0, blocked: 0, notRun: 0, passRate: 100 },
  openBySeverity: "1 Low",
  openDefects: [uat.openDefects[1]],
  blockedCases: [],
  failedCases: [],
};

const delay: DelayFacts = {
  milestone: "Phase 1 MVP",
  planned: new Date("2026-12-15T00:00:00Z"),
  forecast: new Date("2026-12-29T00:00:00Z"),
  reason: "the payment gateway vendor gave us sandbox credentials 10 days late",
  action: "two developers moved onto the payment module",
};

describe("greeting", () => {
  it("names the client's team, or says hello", () => {
    expect(greeting("DED")).toBe("Dear DED team,");
    expect(greeting(null)).toBe("Hello,");
    expect(greeting("  ")).toBe("Hello,");
  });
});

describe("stripLetter", () => {
  it("takes off a greeting, on its own line or leading the text, and everything from the sign-off on", () => {
    expect(stripLetter("Dear DED team,\n\nThe vendor was late.\n\nBest regards,\n[Your name]")).toBe("The vendor was late.");
    expect(stripLetter("Hi Omar, the vendor was late. Thanks again for waiting.")).toBe("the vendor was late. Thanks again for waiting.");
    expect(stripLetter("The vendor was late.")).toBe("The vendor was late.");
  });
});

describe("sprintCoverEmail", () => {
  it("wraps the highlights in code-written lines, with the meeting link only when it's a link", () => {
    const e = sprintCoverEmail(sprint, ctx, "https://teams.example/r");
    expect(e.subject).toBe("Smart Induction: Sprint 6 report");
    expect(e.compose("We delivered the avatar.")).toBe(
      [
        "Dear DED team,",
        "Please find attached the Sprint 6 report for Smart Induction.",
        "We delivered the avatar.",
        "Sprint review meeting: https://teams.example/r",
        "Please let us know if you have any questions or feedback.",
        "Best regards,\nLocal PM",
      ].join("\n\n")
    );
    expect(sprintCoverEmail(sprint, ctx, "javascript:alert(1)").compose("")).not.toMatch(/meeting/);
    expect(sprintCoverEmail({ ...sprint, planOnly: true, closed: false }, ctx).subject).toBe("Smart Induction: Sprint 6 plan");
    expect(sprintCoverEmail({ ...sprint, closed: false }, ctx).compose("")).toMatch(/\(the sprint is still running\)/);
  });

  it("drops what the email already says and numbers not in the facts", () => {
    const clean = sprintCoverEmail(sprint, ctx).paragraph!.clean;
    expect(
      clean(
        "Dear DED team, hope you are well. This sprint we delivered lip sync for the avatar and loaded 12 quiz questions. We finished 9 tasks. Next sprint we will build the leaderboard. Please let us know any questions. Best regards"
      )
    ).toBe("This sprint we delivered lip sync for the avatar and loaded 12 quiz questions. Next sprint we will build the leaderboard.");
  });
});

describe("uatSignoffEmail", () => {
  it("states the counts in code, by severity when there is only one", () => {
    expect(uatCountsSentence(uat)).toBe("Of the 24 test cases, 18 passed, 2 failed, 1 is blocked and 3 have not been run yet. 3 defects are still open (1 High, 2 Low).");
    expect(uatCountsSentence(passed)).toBe("All 24 test cases passed. 1 Low defect is still open.");
  });

  it("asks for sign-off outright, with no model, when everything passed and nothing severe is open", () => {
    expect(uatReadyForSignoff(passed)).toBe(true);
    const e = uatSignoffEmail(passed, { ...ctx, client: null })!;
    expect(e.paragraph).toBeUndefined();
    expect(e.subject).toBe("Smart Induction: UAT sign-off for all releases");
    expect(e.compose("")).toMatch(/^Hello,\n\nPlease find attached the UAT report for all releases of Smart Induction\. All 24 test cases passed\./);
    expect(e.compose("")).toMatch(/reply to confirm sign-off for all releases\? The open defects are listed in the report\./);
  });

  it("explains what's open with the UAT note's checks, and offers sign-off with known issues", () => {
    expect(uatReadyForSignoff(uat)).toBe(false);
    const e = uatSignoffEmail(uat, ctx)!;
    expect(e.compose("Para.")).toMatch(/Para\.\n\nIf you're happy to sign off Release 1\.0 — MVP with these as known issues/);
    // A wrong fix date and a sign-off prediction go; so does a thank-you.
    expect(e.paragraph!.clean("Sign-off is waiting on D4, with a fix due on 20 Dec 2026. The blocked case U12 waits on D4. Sign-off will happen next week. Thank you for your patience.")).toBe(
      "The blocked case U12 waits on D4."
    );
  });

  it("has nothing to ask with no test cases", () => {
    expect(uatSignoffEmail({ ...uat, cases: { total: 0, passed: 0, failed: 0, blocked: 0, notRun: 0, passRate: null } }, ctx)).toBeNull();
  });
});

describe("delay notice", () => {
  it("states the dates and the slip in code", () => {
    expect(slipText(delay.planned, delay.forecast)).toBe("2 weeks");
    expect(slipText(delay.planned, new Date("2026-12-18T00:00:00Z"))).toBe("3 days");
    expect(slipText(delay.planned, new Date("2026-12-16T00:00:00Z"))).toBe("1 day");
    const e = delayNoticeEmail(delay, ctx);
    expect(e.subject).toBe("Smart Induction: Phase 1 MVP moves to 29 Dec 2026");
    expect(e.compose("Why.")).toMatch(/Phase 1 MVP for Smart Induction will now be delivered on 29 Dec 2026, 2 weeks later than the planned 15 Dec 2026\.\n\nWhy\.\n\nWe're sorry/);
    expect(delayNoticeEmail({ ...delay, action: " " }, ctx).compose("")).toMatch(/We'll keep you updated on progress\. We're sorry/);
  });

  it("keeps the PM's reason and steps, and drops dates, numbers, promises and invented steps", () => {
    const text = [
      "Dear DED team,",
      "The payment gateway vendor gave us the sandbox credentials 10 days late, so payment testing slipped.",
      "We have moved two developers onto the payment module, to ensure the new date is met.",
      "The new date is 30 Dec 2026.",
      "We apologise for the delay.",
      "This will not happen again.",
      "We have also hired a contractor to speed up design work.",
      "We are confident the project remains on track.",
    ].join(" ");
    expect(cleanDelayParagraph(text, delay)).toBe(
      "The payment gateway vendor gave us the sandbox credentials 10 days late, so payment testing slipped. We have moved two developers onto the payment module."
    );
    expect(cleanDelayParagraph("The vendor was late. There are no immediate steps we can take.", { ...delay, action: "" })).toBe("The vendor was late.");
  });

  it("asks for one more try when the paragraph doesn't give the reason", () => {
    expect(looksLikeDelayParagraph("The payment vendor gave us the sandbox credentials late, so testing slipped by a while.", delay)).toBe(true);
    expect(looksLikeDelayParagraph("We are working hard to deliver the milestone as soon as we possibly can.", delay)).toBe(false);
  });

  it("is offered only for an open milestone whose forecast is later than its plan", () => {
    const planned = new Date("2026-12-15T00:00:00Z");
    expect(delayed({ plannedDate: planned, forecastDate: new Date("2026-12-20T00:00:00Z"), done: false })).toBe(true);
    expect(delayed({ plannedDate: planned, forecastDate: new Date("2026-12-20T00:00:00Z"), done: true })).toBe(false);
    expect(delayed({ plannedDate: planned, forecastDate: planned, done: false })).toBe(false);
    expect(delayed({ plannedDate: planned, forecastDate: new Date("2026-12-10T00:00:00Z"), done: false })).toBe(false);
    expect(delayed({ plannedDate: null, forecastDate: planned, done: false })).toBe(false);
  });
});
