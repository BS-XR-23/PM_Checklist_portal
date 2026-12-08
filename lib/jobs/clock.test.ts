import { describe, it, expect } from "vitest";
import { dailySlot, localParts, parseWeekdays } from "./clock";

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
