import { describe, it, expect } from "vitest";
import {
  currentStage,
  isSlipped,
  reminderBand,
  checklistCompletionPct,
  isTrackedChecklistItem,
  wbsPlannedValue,
  wbsActualValue,
  competencyCpi,
  sprintEarnedValue,
  manDaysFromHours,
  sprintOwnHours,
  sprintTotalsFromContributions,
  parseSprintContributions,
  shownSprintContribution,
  type SprintTaskContribution,
} from "./calculations";

function contribution(overrides: Partial<SprintTaskContribution> = {}): SprintTaskContribution {
  return {
    taskId: "t1",
    wbsNumber: "1.1",
    title: "Task",
    storyPoints: 0,
    pctComplete: 0,
    sprintOwnHours: 0,
    competencyMultiplier: 1,
    ...overrides,
  };
}


describe("currentStage", () => {
  const STAGES = ["Planning", "Development", "Release"] as const;

  it("returns the first stage with an incomplete item", () => {
    const items = [
      { stage: "Planning", status: "COMPLETED" },
      { stage: "Development", status: "IN_PROGRESS" },
      { stage: "Release", status: "NOT_STARTED" },
    ];
    expect(currentStage(items, STAGES)).toBe("Development");
  });

  it("a stage that's all COMPLETED or NOT_APPLICABLE counts as done — moves to the next stage", () => {
    const items = [
      { stage: "Planning", status: "COMPLETED" },
      { stage: "Development", status: "NOT_APPLICABLE" },
      { stage: "Release", status: "NOT_STARTED" },
    ];
    expect(currentStage(items, STAGES)).toBe("Release");
  });

  it("returns null when every item is COMPLETED or NOT_APPLICABLE", () => {
    const items = [
      { stage: "Planning", status: "COMPLETED" },
      { stage: "Development", status: "NOT_APPLICABLE" },
      { stage: "Release", status: "COMPLETED" },
    ];
    expect(currentStage(items, STAGES)).toBeNull();
  });

  it("skips stages with no items at all", () => {
    const items = [{ stage: "Release", status: "NOT_STARTED" }];
    expect(currentStage(items, STAGES)).toBe("Release");
  });
});

describe("isSlipped", () => {
  const planned = new Date("2026-01-01");
  const actualPastDue = new Date("2026-02-01");

  it("flags an actual date that's slipped past the planned date on an incomplete item", () => {
    expect(isSlipped(planned, actualPastDue, "IN_PROGRESS")).toBe(true);
  });

  it("never flags a COMPLETED item, even if the actual date slipped", () => {
    expect(isSlipped(planned, actualPastDue, "COMPLETED")).toBe(false);
  });

  it("never flags a NOT_APPLICABLE item, even if the actual date slipped", () => {
    expect(isSlipped(planned, actualPastDue, "NOT_APPLICABLE")).toBe(false);
  });

  it("no flag when either date is missing", () => {
    expect(isSlipped(null, actualPastDue, "IN_PROGRESS")).toBe(false);
    expect(isSlipped(planned, null, "IN_PROGRESS")).toBe(false);
  });
});

describe("reminderBand", () => {
  const today = new Date("2026-07-30");

  it("flags a past Planned Date as OVERDUE", () => {
    expect(reminderBand(new Date("2026-07-20"), false, today)).toBe("OVERDUE");
  });

  it("flags today and within the next 7 days as DUE_SOON", () => {
    expect(reminderBand(new Date("2026-07-30"), false, today)).toBe("DUE_SOON");
    expect(reminderBand(new Date("2026-08-06"), false, today)).toBe("DUE_SOON");
  });

  it("due today is DUE_SOON all day, not OVERDUE once the clock passes midnight", () => {
    const afternoon = new Date("2026-07-30T15:00:00");
    expect(reminderBand(new Date("2026-07-30T00:00:00"), false, afternoon)).toBe("DUE_SOON");
    expect(reminderBand(new Date("2026-07-29T00:00:00"), false, afternoon)).toBe("OVERDUE");
    expect(reminderBand(new Date("2026-08-06T00:00:00"), false, afternoon)).toBe("DUE_SOON");
    expect(reminderBand(new Date("2026-08-07T00:00:00"), false, afternoon)).toBeNull();
  });

  it("does not flag a Planned Date more than 7 days out", () => {
    expect(reminderBand(new Date("2026-08-07"), false, today)).toBeNull();
  });

  it("does not flag when there's no Planned Date", () => {
    expect(reminderBand(null, false, today)).toBeNull();
  });

  it("never flags a done item, even if overdue", () => {
    expect(reminderBand(new Date("2026-07-01"), true, today)).toBeNull();
  });
});

describe("checklistCompletionPct", () => {
  it("excludes NOT_APPLICABLE items from both numerator and denominator", () => {
    const items = [
      { status: "COMPLETED" },
      { status: "COMPLETED" },
      { status: "NOT_APPLICABLE" },
      { status: "IN_PROGRESS" },
    ];
    // 2 completed / 3 applicable, not / 4 total
    expect(checklistCompletionPct(items)).toBeCloseTo(2 / 3);
  });

  it("returns 0 when there are no items", () => {
    expect(checklistCompletionPct([])).toBe(0);
  });

  it("returns 0 when every item is NOT_APPLICABLE (no applicable items at all)", () => {
    expect(checklistCompletionPct([{ status: "NOT_APPLICABLE" }, { status: "NOT_APPLICABLE" }])).toBe(0);
  });

  it("returns 1 when every applicable item is COMPLETED", () => {
    expect(checklistCompletionPct([{ status: "COMPLETED" }, { status: "NOT_APPLICABLE" }])).toBe(1);
  });
});

describe("wbsPlannedValue", () => {
  it("sums estimated story points across tasks", () => {
    expect(wbsPlannedValue([{ points: 7 }, { points: 3.5 }])).toBe(10.5);
  });

  it("returns 0 for no tasks", () => {
    expect(wbsPlannedValue([])).toBe(0);
  });
});

describe("wbsActualValue", () => {
  it("sums real days spent weighted by each assignee's competency multiplier", () => {
    const tasks = [
      { actualManDays: 4, competencyMultiplier: 1.3 }, // Senior
      { actualManDays: 2, competencyMultiplier: 1 }, // Mid/baseline
    ];
    expect(wbsActualValue(tasks)).toBeCloseTo(4 * 1.3 + 2 * 1, 5);
  });

  it("returns 0 for no tasks", () => {
    expect(wbsActualValue([])).toBe(0);
  });
});

describe("competencyCpi", () => {
  it("EV/AV > 1 means over-estimated — took less effort than planned", () => {
    expect(competencyCpi(10, 5)).toBe(2);
  });

  it("EV/AV < 1 means under-estimated — took more effort than planned", () => {
    expect(competencyCpi(5, 10)).toBe(0.5);
  });

  it("returns null when nothing has been logged yet (AV = 0), not Infinity", () => {
    expect(competencyCpi(10, 0)).toBeNull();
  });
});

describe("sprintEarnedValue", () => {
  it("a task at exactly 100% earns its full story points", () => {
    expect(sprintEarnedValue([{ points: 10, pctComplete: 1 }])).toBe(10);
  });

  it("a task at 60% earns nothing — 0/100 rule, no partial credit", () => {
    expect(sprintEarnedValue([{ points: 10, pctComplete: 0.6 }])).toBe(0);
  });

  it("mixes done and not-done tasks correctly", () => {
    const tasks = [
      { points: 10, pctComplete: 1 },
      { points: 5, pctComplete: 0.99 },
      { points: 8, pctComplete: 1 },
    ];
    expect(sprintEarnedValue(tasks)).toBe(18);
  });

  it("returns 0 for an empty list", () => {
    expect(sprintEarnedValue([])).toBe(0);
  });
});

describe("manDaysFromHours", () => {
  it("converts hours to man-days using an 8-hour day", () => {
    expect(manDaysFromHours(16)).toBe(2);
    expect(manDaysFromHours(4)).toBe(0.5);
  });

  it("returns 0 for 0 hours", () => {
    expect(manDaysFromHours(0)).toBe(0);
  });
});

describe("sprintOwnHours", () => {
  it("subtracts the entry baseline from lifetime actualHours", () => {
    expect(sprintOwnHours(28, 20)).toBe(8);
  });

  it("clamps at 0 rather than going negative (e.g. a downward data-entry correction)", () => {
    expect(sprintOwnHours(15, 20)).toBe(0);
  });

  it("a freshly-committed task (baseline == current hours) starts at 0", () => {
    expect(sprintOwnHours(20, 20)).toBe(0);
  });
});

describe("sprintTotalsFromContributions", () => {
  it("computes PV/EV/AV from a list of contribution entries", () => {
    const entries = [
      contribution({ storyPoints: 10, pctComplete: 1, sprintOwnHours: 40, competencyMultiplier: 1 }),
      contribution({ storyPoints: 5, pctComplete: 0.5, sprintOwnHours: 10, competencyMultiplier: 1 }),
    ];
    const totals = sprintTotalsFromContributions(entries);
    expect(totals.plannedValue).toBe(15);
    expect(totals.earnedValue).toBe(10); // only the fully-done task earns (0/100 rule)
    expect(totals.actualValue).toBeCloseTo(6.25); // (40+10)/8 man-days x 1
  });
});
describe("parseSprintContributions", () => {
  it("returns [] for anything that isn't an array (e.g. an unset Json column)", () => {
    expect(parseSprintContributions(null)).toEqual([]);
    expect(parseSprintContributions(undefined)).toEqual([]);
    expect(parseSprintContributions({})).toEqual([]);
  });

  it("ignores the retired Budget Tracker fields in old snapshots", () => {
    const parsed = parseSprintContributions([{ taskId: "t1", wbsNumber: "1", title: "x", storyPoints: 3, pctComplete: 1, sprintOwnHours: 8, competencyMultiplier: 1, manDayRate: 100, roleName: "Engineer" }]);
    expect(parsed[0]).toEqual({ taskId: "t1", wbsNumber: "1", title: "x", storyPoints: 3, pctComplete: 1, sprintOwnHours: 8, competencyMultiplier: 1 });
  });

  it("fills in defaults for a pre-migration snapshot missing the newer fields", () => {
    const parsed = parseSprintContributions([{ taskId: "t1", wbsNumber: "1.1", title: "Old task", storyPoints: 5, pctComplete: 1 }]);
    expect(parsed).toEqual([
      { taskId: "t1", wbsNumber: "1.1", title: "Old task", storyPoints: 5, pctComplete: 1, sprintOwnHours: 0, competencyMultiplier: 1 },
    ]);
  });
});


describe("recurring cadence items (isTrackedChecklistItem)", () => {
  it("are excluded from completion % — never 'done', so they can't drag it down", () => {
    expect(
      checklistCompletionPct([
        { status: "COMPLETED" },
        { status: "NOT_STARTED", isRecurring: true },
        { status: "NOT_STARTED", isRecurring: true },
      ])
    ).toBe(1);
  });

  it("regression: don't pin the current stage to the first stage that holds one", () => {
    const STAGES = ["Governance", "Planning", "Closure"] as const;
    const items = [
      { stage: "Governance", status: "COMPLETED" },
      { stage: "Governance", status: "IN_PROGRESS", isRecurring: true }, // weekly CPI/SPI report
      { stage: "Planning", status: "IN_PROGRESS" },
    ];
    expect(currentStage(items, STAGES)).toBe("Planning"); // was "Governance" forever
  });

  it("a stage holding only recurring items is skipped entirely", () => {
    expect(currentStage([{ stage: "Governance", status: "NOT_STARTED", isRecurring: true }], ["Governance"])).toBeNull();
  });

  it("isTrackedChecklistItem: N/A and recurring are untracked, everything else is tracked", () => {
    expect(isTrackedChecklistItem({ status: "NOT_STARTED" })).toBe(true);
    expect(isTrackedChecklistItem({ status: "NOT_APPLICABLE" })).toBe(false);
    expect(isTrackedChecklistItem({ status: "COMPLETED", isRecurring: true })).toBe(false);
  });
});

describe("shownSprintContribution", () => {
  it("leaves out the competency multiplier and the old man-day rate and role", () => {
    const [entry] = parseSprintContributions([
      { taskId: "t1", wbsNumber: "1.1", title: "Login", storyPoints: 3, pctComplete: 1, sprintOwnHours: 12, competencyMultiplier: 1.4, manDayRate: 9000, roleName: "Senior Dev" },
    ]);
    expect(shownSprintContribution(entry)).toEqual({ taskId: "t1", wbsNumber: "1.1", title: "Login", storyPoints: 3, pctComplete: 1, sprintOwnHours: 12 });
  });
});
