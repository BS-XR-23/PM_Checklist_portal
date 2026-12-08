// When is a daily job due? Pure (no DB) — tested in clock.test.ts.
//
// Jobs are scheduled in the team's local time zone (APP_TIME_ZONE, default
// Asia/Dhaka), not the server's, so "8:00" means 8:00 in the office wherever
// the container runs.

export const DEFAULT_TIME_ZONE = "Asia/Dhaka";

export type LocalParts = { date: string; hour: number; minute: number; weekday: number };

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function localParts(now: Date, timeZone: string = DEFAULT_TIME_ZONE): LocalParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    weekday: WEEKDAYS[get("weekday")] ?? 0,
  };
}

export type DailySchedule = { hour: number; minute: number; skipWeekdays?: number[] };

/**
 * Today's slot for a daily job: its run key (the local date) and whether
 * it's due yet. A slot stays due for the rest of the day, so a server that
 * was down at 8:00 still sends the digest when it comes back at 9:30.
 */
export function dailySlot(now: Date, schedule: DailySchedule, timeZone: string = DEFAULT_TIME_ZONE): { runKey: string; due: boolean } {
  const local = localParts(now, timeZone);
  const skipped = schedule.skipWeekdays?.includes(local.weekday) ?? false;
  const reached = local.hour * 60 + local.minute >= schedule.hour * 60 + schedule.minute;
  return { runKey: local.date, due: reached && !skipped };
}

/** "5,6" -> [5, 6]; ignores anything that isn't 0-6. */
export function parseWeekdays(value: string | undefined): number[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
}
