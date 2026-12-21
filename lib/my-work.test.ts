import { describe, it, expect } from "vitest";
import { STEP_SOURCES, applySnoozes, canMarkDone, canReschedule, nextWorkingDay, quickDates, validateSnoozeUntil } from "./my-work";

describe("which actions apply", () => {
  it("marks action items, dependencies and presales actions done in one click", () => {
    expect(canMarkDone("ACTION_ITEM")).toBe(true);
    expect(canMarkDone("DEPENDENCY")).toBe(true);
    expect(canMarkDone("PRESALES_ACTION_ITEM")).toBe(true);
    expect(canMarkDone("CHECKLIST")).toBe(false); // opens complete-with-evidence
    expect(canMarkDone("PRESALES_STALE")).toBe(false);
  });
  it("reschedules anything with a date", () => {
    expect(canReschedule("CHECKLIST")).toBe(true);
    expect(canReschedule("PRESALES_OPPORTUNITY")).toBe(true);
    expect(canReschedule("PRESALES_STALE")).toBe(false);
  });
  it("only snoozes a step that's done on its own page", () => {
    for (const s of STEP_SOURCES) expect([canMarkDone(s), canReschedule(s)]).toEqual([false, false]);
  });
});

describe("dates", () => {
  it("skips the Bangladesh weekend", () => {
    // Thu 10 Dec 2026 -> Sun 13 Dec
    expect(nextWorkingDay(new Date(2026, 11, 10, 15))).toEqual(new Date(2026, 11, 13));
    // Mon 7 Dec -> Tue 8 Dec
    expect(nextWorkingDay(new Date(2026, 11, 7))).toEqual(new Date(2026, 11, 8));
  });
  it("offers three quick choices", () => {
    const q = quickDates(new Date(2026, 11, 7, 9));
    expect(q.map((x) => x.label)).toEqual(["Next working day", "In 3 days", "In a week"]);
    expect(q[2].date).toEqual(new Date(2026, 11, 14));
  });
  it("snoozes to a day after today, within 90 days", () => {
    const today = new Date(2026, 11, 8, 10);
    expect(validateSnoozeUntil(new Date(2026, 11, 9, 18), today)).toEqual(new Date(2026, 11, 9));
    expect(() => validateSnoozeUntil(new Date(2026, 11, 8), today)).toThrow(/after today/);
    expect(() => validateSnoozeUntil(new Date(2027, 2, 9), today)).toThrow(/90 days/);
    expect(() => validateSnoozeUntil(new Date("nope"), today)).toThrow();
  });
});

describe("applySnoozes", () => {
  it("hides items snoozed until later and brings them back after", () => {
    const items = [
      { source: "CHECKLIST", entityId: "a" },
      { source: "ACTION_ITEM", entityId: "a" },
      { source: "ACTION_ITEM", entityId: "b" },
    ];
    const now = new Date(2026, 11, 8, 12);
    const { visible, snoozed } = applySnoozes(items, [
      { source: "ACTION_ITEM", entityId: "a", until: new Date(2026, 11, 10) },
      { source: "ACTION_ITEM", entityId: "b", until: new Date(2026, 11, 8) }, // expired
    ], now);
    expect(visible.map((v) => `${v.source}:${v.entityId}`)).toEqual(["CHECKLIST:a", "ACTION_ITEM:b"]);
    expect(snoozed).toHaveLength(1);
    expect(snoozed[0].snoozedUntil).toEqual(new Date(2026, 11, 10));
  });
});
