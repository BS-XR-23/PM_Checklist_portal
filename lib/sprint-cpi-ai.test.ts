import { describe, expect, it } from "vitest";
import { cleanSprintCpiNote, looksLikeCpiNote, sprintCpiExplainable, sprintCpiFactsText, sprintCpiMessages, toSprintCpiFacts, type SprintCpiInput } from "./sprint-cpi-ai";

const t = (wbsNumber: string, title: string, storyPoints: number, pctComplete: number, hours: number | null) => ({ wbsNumber, title, storyPoints, pctComplete, hours });

const input: SprintCpiInput = {
  sprintName: "Sprint 4",
  closed: true,
  pv: 30,
  ev: 18,
  av: 24,
  tasks: [
    t("2.4", "Login with OTP", 3, 1, 48),
    t("2.5", "Profile page", 5, 1, 0),
    t("2.6", "Settings", 10, 1, 60),
    t("3.1", "Payment gateway", 8, 0.7, 40),
    t("3.2", "Receipts", 4, 0, 0),
  ],
};

describe("toSprintCpiFacts", () => {
  it("works out the figures, bands and what drives them", () => {
    const f = toSprintCpiFacts(input);
    expect(f).toMatchObject({ spi: 0.6, effortIndex: 0.75, spiBand: "Off Track", effortBand: "Off Track" });
    expect(f.tasks).toEqual({ total: 5, finished: 3, finishedPoints: 18, unfinished: 2, unfinishedPoints: 12, finishedNoHours: 1 });
    expect(f.unfinished).toEqual([
      { label: "3.1 Payment gateway", points: 8, pct: 70 },
      { label: "3.2 Receipts", points: 4, pct: 0 },
    ]);
    // 2.4: 6 days against 3 points. 2.6 (7.5 days against 10) and 3.1 (5 against 8) are within estimate.
    expect(f.overruns).toEqual([{ label: "2.4 Login with OTP", points: 3, loggedDays: 6 }]);
  });

  it("has nothing to explain before anything is planned or logged", () => {
    const f = toSprintCpiFacts({ ...input, pv: 0, ev: 0, av: 0 });
    expect(f.spi).toBeNull();
    expect(sprintCpiExplainable(f)).toBe(false);
    expect(sprintCpiFactsText(f)).toContain("SPI: not available");
  });

  it("tells the model a running sprint's SPI rises as tasks finish, and leaves out hours it doesn't have", () => {
    const f = toSprintCpiFacts({ ...input, closed: false, tasks: input.tasks.map((x) => ({ ...x, hours: null })) });
    expect(f.overruns).toEqual([]);
    expect(f.tasks.finishedNoHours).toBe(0);
    const [system, user] = sprintCpiMessages(f);
    expect(system.content).toMatch(/Do not name or blame people/);
    expect(user.content).toContain("still running: EV counts only tasks already at 100%");
    expect(user.content).not.toMatch(/competency multiplier|Took longer/);
  });
});

describe("cleanSprintCpiNote", () => {
  const f = toSprintCpiFacts(input);

  it("keeps sentences built from the facts, including a ratio as a percentage", () => {
    const text =
      "The SPI of 0.6 is Off Track: the sprint earned 18 of its 30 planned points, or 60% of the plan. 3.1 Payment gateway is at 70% and earns nothing until it is finished.";
    expect(cleanSprintCpiNote(text, f)).toBe(text);
  });

  it("drops invented numbers, band contradictions, money, labels and repeats", () => {
    const text = [
      "**Explanation:** The SPI of 0.6 means the schedule is on track.",
      "The Effort Index of 0.8 is close to plan.",
      "The team spent $3,000 more than planned.",
      "The Effort Index of 0.75 is Off Track, so the work took more effort than estimated.",
      "The Effort Index of 0.75 is Off Track, so the work took more effort than estimated.",
      "Finish 3.1 Payment gateway first.",
    ].join("\n");
    expect(cleanSprintCpiNote(text, f)).toBe("The Effort Index of 0.75 is Off Track, so the work took more effort than estimated. Finish 3.1 Payment gateway first.");
  });

  it("drops talk of unfinished tasks when every task finished", () => {
    const done = toSprintCpiFacts({ ...input, tasks: input.tasks.map((x) => ({ ...x, pctComplete: 1 })) });
    expect(cleanSprintCpiNote("All tasks were finished. Next sprint, focus on completing the remaining tasks. The biggest unfinished task, 2.4 Login with OTP, ran long.", done)).toBe(
      "All tasks were finished."
    );
  });

  it("ignores small overruns and names who the next step is for", () => {
    const small = toSprintCpiFacts({ ...input, tasks: [t("1.1", "Tiny", 0.3, 1, 3.2)] });
    expect(small.overruns).toEqual([]);
    expect(cleanSprintCpiNote("1.1 Tiny took longer than estimated. The SPI of 0.6 is Off Track.", small)).toBe("The SPI of 0.6 is Off Track.");
    expect(sprintCpiFactsText(small)).toContain("Next step is for: the next sprint");
    expect(sprintCpiFactsText(toSprintCpiFacts({ ...input, closed: false }))).toContain("Next step is for: the rest of this sprint");
  });

  it("allows a band word when both figures are in one sentence", () => {
    const text = "SPI is Off Track while effort is on track.";
    expect(cleanSprintCpiNote(text, f)).toBe(text);
  });
});

describe("looksLikeCpiNote", () => {
  it("wants at least two sentences about schedule or effort", () => {
    expect(looksLikeCpiNote("The SPI of 0.6 is Off Track because big tasks are unfinished. Finish the payment gateway first, then re-estimate the rest.")).toBe(true);
    expect(looksLikeCpiNote("Finish the payment gateway first.")).toBe(false);
    expect(looksLikeCpiNote("Tasks are unfinished and need attention soon. The team should finish them first before moving on to new work.")).toBe(false);
  });
});
