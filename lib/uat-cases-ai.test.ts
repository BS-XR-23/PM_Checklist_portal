import { describe, expect, it } from "vitest";
import { buildUatDraft, formatSteps, parseStepsText, parseUatAnswer, uatMessages, uatScenarioFor, uatTaskLabel, FLAG_NO_REQUIREMENT, FLAG_SAME_EXPECTED, MAX_REQUIREMENT_CHARS } from "./uat-cases-ai";

describe("uatMessages", () => {
  it("sends the feature and its requirement", () => {
    const [system, user] = uatMessages({ title: " Book a slot ", requirement: "Patients pick a free slot." });
    expect(system.content).toMatch(/1 to 4 cases/);
    expect(user.content).toBe('Feature: "Book a slot"\nRequirement: "Patients pick a free slot."');
  });

  it("says when there's no requirement, and caps a long one", () => {
    expect(uatMessages({ title: "Book a slot" })[1].content).toMatch(/none given/);
    const long = uatMessages({ title: "X", requirement: "a".repeat(MAX_REQUIREMENT_CHARS + 500) })[1].content;
    expect(long.length).toBeLessThan(MAX_REQUIREMENT_CHARS + 40);
  });
});

describe("parseUatAnswer", () => {
  it("tidies cases: numbering stripped, odd priority to Medium, steps from a string, repeats and empties dropped", () => {
    const answer = `Here you go: ${JSON.stringify({
      cases: [
        { title: "Book a free slot.", preconditions: "None", steps: ["1. Open the app", "2) Pick a slot", "", "- Tap Book"], expectedResult: " The booking is confirmed. ", priority: "high" },
        { title: "book a free slot", steps: ["Open"], expectedResult: "x", priority: "Low" },
        { title: "Slot already taken", steps: "1. Open the app 2. Pick a taken slot", expectedResult: "An error shows.", priority: "Critical" },
        { title: "No steps", steps: [], expectedResult: "x", priority: "Low" },
        { title: "", steps: ["Open"], expectedResult: "x", priority: "Low" },
      ],
    })}`;
    expect(parseUatAnswer(answer)).toEqual([
      { title: "Book a free slot", preconditions: "", steps: ["Open the app", "Pick a slot", "Tap Book"], expectedResult: "The booking is confirmed.", priority: "High" },
      { title: "Slot already taken", preconditions: "", steps: ["Open the app", "Pick a taken slot"], expectedResult: "An error shows.", priority: "Medium" },
    ]);
  });

  it("keeps at most 4 cases", () => {
    const cases = Array.from({ length: 6 }, (_, i) => ({ title: `Case ${i}`, steps: ["Open"], expectedResult: "ok", priority: "Low" }));
    expect(parseUatAnswer(JSON.stringify({ cases }))).toHaveLength(4);
  });

  it("throws when there's nothing usable", () => {
    expect(() => parseUatAnswer("sorry")).toThrow();
    expect(() => parseUatAnswer('{"cases":[]}')).toThrow(/no usable/);
  });
});

describe("buildUatDraft", () => {
  it("links cases to their task and leaves existing or repeated titles unticked", () => {
    const c = (title: string) => ({ title, preconditions: "", steps: ["Open"], expectedResult: "ok", priority: "High" as const });
    const draft = buildUatDraft(
      [
        { task: { id: "t1", wbsNumber: "1.1.1", title: "Booking: Book a slot", milestoneId: "m1", requirement: "Patients book." }, cases: [c("Book a free slot"), c("Log in with valid details")] },
        { task: { id: "t2", wbsNumber: "", title: "Cancel", milestoneId: null }, cases: [c("book a FREE slot"), c("Cancel a booking")] },
      ],
      ["Log in with valid details"]
    );
    expect(draft.map((d) => [d.key, d.title, d.include, d.duplicate, d.taskId, d.taskLabel, d.milestoneId])).toEqual([
      ["c1", "Book a free slot", true, false, "t1", "1.1.1 Booking: Book a slot", "m1"],
      ["c2", "Log in with valid details", false, true, "t1", "1.1.1 Booking: Book a slot", "m1"],
      ["c3", "book a FREE slot", false, true, "t2", "Cancel", null],
      ["c4", "Cancel a booking", true, false, "t2", "Cancel", null],
    ]);
    // Both t1 cases share "ok" as their expected result; t2 had no requirement.
    expect(draft.map((d) => d.flags)).toEqual([
      [FLAG_SAME_EXPECTED],
      [FLAG_SAME_EXPECTED],
      [FLAG_NO_REQUIREMENT, FLAG_SAME_EXPECTED],
      [FLAG_NO_REQUIREMENT, FLAG_SAME_EXPECTED],
    ]);
  });
});

describe("steps text", () => {
  it("numbers steps for storage and reads them back", () => {
    const text = formatSteps(["Open the app", "Tap Book"]);
    expect(text).toBe("1. Open the app\n2. Tap Book");
    expect(parseStepsText(`${text}\n\n3. Check the email`)).toEqual(["Open the app", "Tap Book", "Check the email"]);
  });
});

describe("task label and scenario", () => {
  it("names the task with its WBS# when it has one", () => {
    expect(uatTaskLabel({ wbsNumber: " 1.2 ", title: "Book a slot " })).toBe("1.2 Book a slot");
    expect(uatTaskLabel({ wbsNumber: "", title: "Book a slot" })).toBe("Book a slot");
    expect(uatScenarioFor({ wbsNumber: "1.2", title: "Book a slot" })).toBe("WBS task: 1.2 Book a slot");
  });
});
