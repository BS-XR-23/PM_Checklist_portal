import { describe, expect, it } from "vitest";
import {
  compareHealth,
  healthTrend,
  healthWorseAlert,
  previousWeekOf,
  spiFallingAlert,
  spiFallingStreak,
  worsenedTwoWeeksRunning,
  type SnapshotPoint,
} from "./health-trend-core";

const green = { rag: "GREEN" as const, reasons: [] };
const amber1 = { rag: "AMBER" as const, reasons: ["SPI 0.95"] };
const amber2 = { rag: "AMBER" as const, reasons: ["SPI 0.95", "1 overdue milestone"] };
const red = { rag: "RED" as const, reasons: ["1 open high risk/issue"] };
const none = { rag: "NONE" as const, reasons: [] };
const snap = (weekOf: string, p: { rag: SnapshotPoint["rag"]; reasons: string[] }): SnapshotPoint => ({ weekOf, ...p });

describe("compareHealth", () => {
  it("ranks by colour first", () => {
    expect(compareHealth(green, amber2)).toBe("worse");
    expect(compareHealth(red, amber2)).toBe("better");
    expect(compareHealth(amber2, red)).toBe("worse");
  });
  it("with the same colour, counts the problems", () => {
    expect(compareHealth(amber1, amber2)).toBe("worse");
    expect(compareHealth(amber2, amber1)).toBe("better");
    expect(compareHealth(amber1, { rag: "AMBER", reasons: ["2 overdue milestones"] })).toBe("same");
    expect(compareHealth(green, green)).toBe("same");
  });
  it("has nothing to say when either side has no data", () => {
    expect(compareHealth(none, red)).toBeNull();
    expect(compareHealth(green, none)).toBeNull();
  });
});

describe("previousWeekOf", () => {
  it("goes back seven days, across months and years", () => {
    expect(previousWeekOf("2026-12-13")).toBe("2026-12-06");
    expect(previousWeekOf("2027-01-03")).toBe("2026-12-27");
  });
});

describe("healthTrend", () => {
  it("compares live health with last week's snapshot", () => {
    expect(healthTrend(amber1, snap("2026-12-06", green))).toMatchObject({
      direction: "worse",
      text: "Worse than last week: was Healthy (week of 6 Dec)",
    });
    expect(healthTrend(green, snap("2026-12-06", amber2))?.text).toBe("Better than last week: was At Risk, 2 issues (week of 6 Dec)");
    expect(healthTrend(green, snap("2026-12-06", green))?.direction).toBe("same");
  });
  it("is null without last week's snapshot or without data", () => {
    expect(healthTrend(green, null)).toBeNull();
    expect(healthTrend(none, snap("2026-12-06", green))).toBeNull();
  });
});

describe("worsenedTwoWeeksRunning", () => {
  const thisWeek = "2026-12-13";
  it("needs three consecutive weeks, each worse than the last", () => {
    const weeks = [snap("2026-11-29", green), snap("2026-12-06", amber1), snap("2026-12-13", red)];
    expect(worsenedTwoWeeksRunning(weeks, thisWeek)).toEqual(weeks);
    // Order of the input doesn't matter.
    expect(worsenedTwoWeeksRunning([weeks[2], weeks[0], weeks[1]], thisWeek)).toEqual(weeks);
    // Same colour, more problems, counts as worse.
    expect(worsenedTwoWeeksRunning([snap("2026-11-29", green), snap("2026-12-06", amber1), snap("2026-12-13", amber2)], thisWeek)).not.toBeNull();
  });
  it("uses only the latest three weeks", () => {
    const weeks = [snap("2026-11-22", green), snap("2026-11-29", amber1), snap("2026-12-06", red), snap("2026-12-13", red)];
    expect(worsenedTwoWeeksRunning(weeks, thisWeek)).toBeNull();
  });
  it("ignores a gap, a pause, too little history and old runs", () => {
    expect(worsenedTwoWeeksRunning([snap("2026-11-22", green), snap("2026-12-06", amber1), snap("2026-12-13", red)], thisWeek)).toBeNull();
    expect(worsenedTwoWeeksRunning([snap("2026-11-29", green), snap("2026-12-06", amber1), snap("2026-12-13", amber1)], thisWeek)).toBeNull();
    expect(worsenedTwoWeeksRunning([snap("2026-12-06", amber1), snap("2026-12-13", red)], thisWeek)).toBeNull();
    // Latest is last week: still news. Two weeks ago: not.
    const run = [snap("2026-11-22", green), snap("2026-11-29", amber1), snap("2026-12-06", red)];
    expect(worsenedTwoWeeksRunning(run, thisWeek)).not.toBeNull();
    expect(worsenedTwoWeeksRunning(run, "2026-12-20")).toBeNull();
    // A week with no data breaks the run.
    expect(worsenedTwoWeeksRunning([snap("2026-11-29", none), snap("2026-12-06", amber1), snap("2026-12-13", red)], thisWeek)).toBeNull();
  });
});

describe("spiFallingStreak", () => {
  const today = new Date("2026-12-18T00:00:00Z");
  const hist = (...spis: number[]) => spis.map((spi, i) => ({ spi, endDate: new Date(Date.UTC(2026, 11, 17 - (spis.length - 1 - i) * 14)) }));

  it("warns after three falls in a row", () => {
    expect(spiFallingStreak(hist(1.1, 1.0, 0.96, 0.93), today)).toMatchObject({ falls: 3, values: [1.1, 1.0, 0.96, 0.93] });
    expect(spiFallingStreak(hist(1.2, 1.1, 1.0, 0.96, 0.93), today)).toMatchObject({ falls: 4, values: [1.2, 1.1, 1.0, 0.96, 0.93] });
  });
  it("needs three falls, unbroken, up to the latest sprint", () => {
    expect(spiFallingStreak(hist(1.0, 0.96, 0.93), today)).toBeNull();
    expect(spiFallingStreak(hist(1.1, 1.0, 1.02, 0.96, 0.93), today)).toBeNull();
    expect(spiFallingStreak(hist(1.1, 1.0, 0.96, 0.93, 0.95), today)).toBeNull();
  });
  it("compares at two decimals, as shown", () => {
    expect(spiFallingStreak(hist(1.0, 0.951, 0.949, 0.93), today)).toBeNull(); // 0.95 → 0.95 isn't a fall
  });
  it("ignores a streak whose last sprint ended over 30 days ago", () => {
    expect(spiFallingStreak(hist(1.1, 1.0, 0.96, 0.93), new Date("2027-01-20T00:00:00Z"))).toBeNull();
  });
});

describe("alert text", () => {
  it("names the values and the weeks", () => {
    expect(spiFallingAlert("Atlas", { falls: 3, values: [1.1, 1, 0.96, 0.93] })).toEqual({
      title: "SPI falling: Atlas",
      body: "SPI has fallen 3 sprints in a row: 1.10 → 1.00 → 0.96 → 0.93. Each of those sprints delivered less than planned, and the project is now behind schedule.",
    });
    expect(spiFallingAlert("Atlas", { falls: 3, values: [1.4, 1.3, 1.2, 1.1] }).body).toBe(
      "SPI has fallen 3 sprints in a row: 1.40 → 1.30 → 1.20 → 1.10. Each of those sprints delivered less than planned."
    );
    expect(healthWorseAlert("Atlas", [snap("2026-11-29", green), snap("2026-12-06", amber1), snap("2026-12-13", red)])).toEqual({
      title: "Health worse two weeks running: Atlas",
      body: "Healthy (week of 29 Nov) → At Risk, 1 issue (week of 6 Dec) → Critical, 1 issue (week of 13 Dec). Now: 1 open high risk/issue.",
    });
  });
});
