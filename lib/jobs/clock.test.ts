import { describe, it, expect } from "vitest";
import { dailySlot, intervalSlot, localParts, parseTime, parseWeekdays, slotFor, weeklySlot } from "./clock";

describe("localParts", () => {
  it("reads the wall clock in the given time zone", () => {
    // 2026-12-08 02:30 UTC = 08:30 in Dhaka (UTC+6), a Tuesday
    expect(localParts(new Date("2026-12-08T02:30:00Z"), "Asia/Dhaka")).toEqual({ date: "2026-12-08", hour: 8, minute: 30, weekday: 2 });
  });
  it("rolls the date over at local midnight, not UTC midnight", () => {
    // 2026-12-07 19:00 UTC = 01:00 on the 8th in Dhaka
    expect(localParts(new Date("2026-12-07T19:00:00Z"), "Asia/Dhaka").date).toBe("2026-12-08");
  });
});

describe("dailySlot", () => {
  const eight = { hour: 8, minute: 0 };
  it("is not due before the time, then due for the rest of the day", () => {
    expect(dailySlot(new Date("2026-12-08T01:59:00Z"), eight, "Asia/Dhaka")).toEqual({ runKey: "2026-12-08", due: false });
    expect(dailySlot(new Date("2026-12-08T02:00:00Z"), eight, "Asia/Dhaka")).toEqual({ runKey: "2026-12-08", due: true });
    expect(dailySlot(new Date("2026-12-08T15:00:00Z"), eight, "Asia/Dhaka").due).toBe(true);
  });
  it("skips configured weekdays", () => {
    // 2026-12-11 is a Friday
    expect(dailySlot(new Date("2026-12-11T03:00:00Z"), { ...eight, skipWeekdays: [5, 6] }, "Asia/Dhaka").due).toBe(false);
  });
});

describe("parseWeekdays", () => {
  it("parses a comma list and drops junk", () => {
    expect(parseWeekdays("5, 6")).toEqual([5, 6]);
    expect(parseWeekdays("7,x,0")).toEqual([0]);
    expect(parseWeekdays(undefined)).toEqual([]);
  });
});

describe("weeklySlot", () => {
  const thu5pm = { weekly: true as const, weekday: 4, hour: 17, minute: 0 };
  it("is keyed by the target day and not due before its time", () => {
    // 2026-12-10 is a Thursday; 10:00 UTC = 16:00 Dhaka
    expect(weeklySlot(new Date("2026-12-10T10:00:00Z"), thu5pm, "Asia/Dhaka")).toEqual({ runKey: "2026-12-10", due: false });
    expect(weeklySlot(new Date("2026-12-10T11:00:00Z"), thu5pm, "Asia/Dhaka")).toEqual({ runKey: "2026-12-10", due: true });
  });
  it("catches up for two days, then waits for the next target day", () => {
    expect(weeklySlot(new Date("2026-12-12T03:00:00Z"), thu5pm, "Asia/Dhaka")).toEqual({ runKey: "2026-12-10", due: true });
    // Sunday the 13th: too late to send the week of the 10th
    expect(weeklySlot(new Date("2026-12-13T03:00:00Z"), thu5pm, "Asia/Dhaka")).toEqual({ runKey: "2026-12-10", due: false });
    expect(weeklySlot(new Date("2026-12-16T03:00:00Z"), thu5pm, "Asia/Dhaka")).toEqual({ runKey: "2026-12-10", due: false });
    // Thursday the 17th morning: a new slot, not yet due
    expect(weeklySlot(new Date("2026-12-17T03:00:00Z"), thu5pm, "Asia/Dhaka")).toEqual({ runKey: "2026-12-17", due: false });
  });
  it("crosses month boundaries", () => {
    // 2027-01-02 is a Saturday; the Thursday before is 2026-12-31
    expect(weeklySlot(new Date("2027-01-02T03:00:00Z"), thu5pm, "Asia/Dhaka")).toEqual({ runKey: "2026-12-31", due: true });
  });
});

describe("intervalSlot", () => {
  it("buckets the local time into windows", () => {
    // 03:47 UTC = 09:47 Dhaka
    expect(intervalSlot(new Date("2026-12-08T03:47:00Z"), { everyMinutes: 30 }, "Asia/Dhaka")).toEqual({ runKey: "2026-12-08T09:30", due: true });
    expect(intervalSlot(new Date("2026-12-08T04:00:00Z"), { everyMinutes: 30 }, "Asia/Dhaka").runKey).toBe("2026-12-08T10:00");
  });
});

describe("slotFor", () => {
  it("dispatches on the schedule's shape", () => {
    const now = new Date("2026-12-08T03:47:00Z");
    expect(slotFor(now, { everyMinutes: 60 }, "Asia/Dhaka").runKey).toBe("2026-12-08T09:00");
    expect(slotFor(now, { hour: 8, minute: 0 }, "Asia/Dhaka").runKey).toBe("2026-12-08");
    expect(slotFor(now, { weekly: true, weekday: 0, hour: 9, minute: 0 }, "Asia/Dhaka").runKey).toBe("2026-12-06");
  });
});

describe("parseTime", () => {
  it("parses HH:MM and falls back on junk", () => {
    expect(parseTime("17:30", { hour: 1, minute: 0 })).toEqual({ hour: 17, minute: 30 });
    expect(parseTime("25:00", { hour: 1, minute: 0 })).toEqual({ hour: 1, minute: 0 });
    expect(parseTime(undefined, { hour: 1, minute: 0 })).toEqual({ hour: 1, minute: 0 });
  });
});
