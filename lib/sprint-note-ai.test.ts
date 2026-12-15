import { describe, expect, it } from "vitest";
import { cleanSprintNote, looksLikeNote, noteKind, sprintNoteFactsText, sprintNoteMessages, toSprintNoteFacts } from "./sprint-note-ai";
import type { SprintReportData } from "./sprint-report";

const task = (wbsNumber: string, title: string, milestone: string | null = null) => ({ wbsNumber, title, milestone, storyPoints: 5 });

const base: SprintReportData = {
  projectName: "CareSlot",
  sprintName: "Sprint 3",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-11-12T00:00:00.000Z",
  preparedBy: "PM",
  reportDate: "2026-11-13",
  goal: "online booking",
  planOnly: false,
  closed: true,
  completed: [task("1.1", "Book a slot", "Booking"), task("1.2", "Cancel a booking")],
  carryOver: [
    { ...task("2.1", "Card payment through SSLCommerz"), movedTo: "Sprint 4", pctComplete: 0.8 },
    { ...task("2.2", "Refunds"), movedTo: "Backlog", pctComplete: 0 },
  ],
  velocity: { plannedTasks: 4, completedTasks: 2, carriedTasks: 2, completionRate: 50, plannedPoints: 20, earnedPoints: 10 },
  summary: "",
  pmNote: null,
  feedback: null,
  meetingLink: null,
  plan: { name: "Sprint 4", goal: "payments", periodStart: "2026-11-15T00:00:00.000Z", periodEnd: "2026-11-26T00:00:00.000Z", tasks: [task("2.1", "Card payment through SSLCommerz"), task("3.1", "SMS reminders")] },
};

describe("sprint note facts", () => {
  it("keeps task titles only: no points, no carry-over", () => {
    const f = toSprintNoteFacts(base);
    expect(f.completed).toEqual([
      { title: "Book a slot", milestone: "Booking" },
      { title: "Cancel a booking", milestone: null },
    ]);
    expect(f.next).toEqual({ name: "Sprint 4", goal: "payments", tasks: ["Card payment through SSLCommerz", "SMS reminders"] });
    expect(JSON.stringify(f)).not.toMatch(/storyPoints|"5"|Refunds/);
  });

  it("caps long lists and says how many were left out", () => {
    const many = { ...base, completed: Array.from({ length: 35 }, (_, i) => task(`1.${i}`, `Task ${i}`)) };
    const f = toSprintNoteFacts(many, 30);
    expect(f.completed).toHaveLength(30);
    expect(f.omitted.completed).toBe(5);
    expect(sprintNoteFactsText(f)).toContain("- …and 5 more");
  });
});

describe("sprint note prompt", () => {
  it("gives a review its delivered and next lists", () => {
    const msgs = sprintNoteMessages(toSprintNoteFacts(base));
    const [system, example, answer] = msgs;
    const user = msgs[msgs.length - 1];
    expect(msgs.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(example.content).toContain("- Login screen");
    expect(answer.content).toMatch(/^This sprint we delivered/);
    expect(system.content).toMatch(/two short paragraphs/);
    expect(system.content).toMatch(/Do not say whether all the work was completed, carried over, on time or late/);
    expect(system.content).toMatch(/no numbers, percentages, dates, prices or money/);
    expect(user.content).toBe(
      [
        "Project: CareSlot",
        "Sprint: Sprint 3",
        "Sprint goal: online booking",
        "Sprint status: closed",
        "",
        "Delivered:",
        "- Book a slot (Booking)",
        "- Cancel a booking",
        "",
        "Next sprint: Sprint 4",
        "Next sprint goal: payments",
        "Next sprint work:",
        "- Card payment through SSLCommerz",
        "- SMS reminders",
      ].join("\n")
    );
  });

  it("gives a plan-only report the sprint's own planned work", () => {
    const plan = { ...base, planOnly: true, closed: false, completed: [], carryOver: [], goal: null, plan: { ...base.plan!, name: "Sprint 3", tasks: [task("1.1", "Book a slot")] } };
    const msgs = sprintNoteMessages(toSprintNoteFacts(plan));
    const [system, example, answer] = msgs;
    const user = msgs[msgs.length - 1];
    expect(example.content).toContain("Planned work:");
    expect(answer.content).toMatch(/^This sprint we will focus/);
    expect(system.content).toMatch(/two short paragraphs, under 110 words/);
    expect(system.content).not.toMatch(/themes/);
    expect(user.content).toBe(["Project: CareSlot", "Sprint: Sprint 3", "Sprint goal: (none set)", "", "Planned work:", "- Book a slot"].join("\n"));
  });
});

describe("sprint note prompt, nothing completed yet", () => {
  it("asks only for the next sprint's focus", () => {
    const [system, example, answer] = sprintNoteMessages(toSprintNoteFacts({ ...base, closed: false, completed: [] }));
    expect(example.content).toContain("- (nothing completed)");
    expect(answer.content).toMatch(/^Next sprint we will focus/);
    const facts = toSprintNoteFacts({ ...base, closed: false, completed: [] });
    expect(noteKind(facts)).toBe("next");
    expect(system.content).toMatch(/Nothing in this sprint is completed yet/);
    expect(system.content).toMatch(/Do not describe any work as done/);
  });
});

describe("cleanSprintNote", () => {
  it("removes markdown and labels, keeps paragraphs", () => {
    expect(cleanSprintNote("## Highlights\n**Delivered:** We shipped booking.\n\n- Next sprint: We focus on payments.")).toBe("We shipped booking.\n\nWe focus on payments.");
  });

  it("drops sentences with money figures but keeps money-related features", () => {
    expect(
      cleanSprintNote("We delivered invoice generation and online payments. The module cost BDT 40,000. Billing of 3 hours was added. We also finished reminders.")
    ).toBe("We delivered invoice generation and online payments. We also finished reminders.");
    expect(cleanSprintNote("This was within the $5k budget.")).toBe("");
  });

  it("drops sentences about carry-over and keeps version numbers whole", () => {
    expect(
      cleanSprintNote("We delivered the tour. Nothing carried over to the next sprint. The sprint's scope was completed. Sprint 0.4 adds languages. Two items are unfinished.")
    ).toBe("We delivered the tour. Sprint 0.4 adds languages.");
  });

  it("drops completion and schedule claims and echoed labels", () => {
    expect(
      cleanSprintNote(
        "Sprint 0.3 status: Closed. Sprint 0.3 was closed with all planned work completed. It closed with all the core modules in place. We delivered the tour. Everything is done. The work is on track. Next sprint: Sprint 0.4. Payments were delayed."
      )
    ).toBe("We delivered the tour.");
  });

  it("keeps next-sprint talk to the last paragraph and drops repeats", () => {
    expect(cleanSprintNote("We built the tour. For the next sprint, we add languages.\n\nThe next sprint adds languages. We built the tour.")).toBe(
      "We built the tour.\n\nThe next sprint adds languages."
    );
  });

  it("keeps future tense out of a review's first paragraph, not out of a plan", () => {
    const text = "We built the tour. Other modules will also be developed.\n\nWe will add languages.";
    expect(cleanSprintNote(text, "review")).toBe("We built the tour.\n\nWe will add languages.");
    expect(cleanSprintNote(text, "plan")).toBe(text);
  });

  it("drops talk about themes or a missing goal, and labels standing in for sentences", () => {
    expect(
      cleanSprintNote(
        "We will build the chat. This sprint we won't have a specific goal.\n\nKey themes: User Authentication & Progress Tracking: Building robust log-in. Chat UI & Routing: Creating a chatbot. Next sprint we will focus on payments: the gateway and refunds.",
        "plan"
      )
    ).toBe("We will build the chat.\n\nNext sprint we will focus on payments: the gateway and refunds.");
  });

  it("fixes a sentence that starts with the sprint's name", () => {
    expect(cleanSprintNote("Sprint 0.5, we will focus on the chatbot.", "next")).toBe("In Sprint 0.5, we will focus on the chatbot.");
  });

  it("tells a note from a list of task titles", () => {
    expect(looksLikeNote("This sprint we delivered sign-in and profiles.\n\nNext sprint we will focus on payments and refunds.")).toBe(true);
    expect(looksLikeNote("Audio Service, UI Manager, Tour Services, Login, Playback, UI Wiring, Scene Streaming, Door Triggers.")).toBe(false);
    expect(looksLikeNote("Sign-in and profiles were delivered this sprint for all users.")).toBe(false);
    expect(looksLikeNote("")).toBe(false);
  });

  it("caps the note at 3,000 characters on a word boundary", () => {
    const out = cleanSprintNote("word ".repeat(1000));
    expect(out.length).toBeLessThanOrEqual(3000);
    expect(out.endsWith("word")).toBe(true);
  });
});
