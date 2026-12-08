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

export type WeeklySchedule = { weekly: true; weekday: number; hour: number; minute: number };
export type IntervalSchedule = { everyMinutes: number };
export type JobSchedule = DailySchedule | WeeklySchedule | IntervalSchedule;

function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** How many days after its day a missed weekly run still catches up. */
export const WEEKLY_CATCH_UP_DAYS = 2;

/**
 * This week's slot for a weekly job, keyed by the target day's date. It stays
 * due for WEEKLY_CATCH_UP_DAYS after the day, so a report missed on Thursday
 * because the server was down still goes on Friday or Saturday, but a server
 * first started on a Tuesday doesn't send last Thursday's report.
 */
export function weeklySlot(now: Date, schedule: WeeklySchedule, timeZone: string = DEFAULT_TIME_ZONE): { runKey: string; due: boolean } {
  const local = localParts(now, timeZone);
  const daysSince = (local.weekday - schedule.weekday + 7) % 7;
  const runKey = shiftDate(local.date, -daysSince);
  if (daysSince > 0) return { runKey, due: daysSince <= WEEKLY_CATCH_UP_DAYS };
  return { runKey, due: local.hour * 60 + local.minute >= schedule.hour * 60 + schedule.minute };
}

/** The current window of an every-N-minutes job, e.g. "2026-12-08T09:30" for a 30-minute job at 09:47. Always due. */
export function intervalSlot(now: Date, schedule: IntervalSchedule, timeZone: string = DEFAULT_TIME_ZONE): { runKey: string; due: boolean } {
  const local = localParts(now, timeZone);
  const every = Math.max(1, Math.min(24 * 60, Math.floor(schedule.everyMinutes)));
  const start = Math.floor((local.hour * 60 + local.minute) / every) * every;
  const hh = String(Math.floor(start / 60)).padStart(2, "0");
  const mm = String(start % 60).padStart(2, "0");
  return { runKey: `${local.date}T${hh}:${mm}`, due: true };
}

export function slotFor(now: Date, schedule: JobSchedule, timeZone: string = DEFAULT_TIME_ZONE): { runKey: string; due: boolean } {
  if ("everyMinutes" in schedule) return intervalSlot(now, schedule, timeZone);
  if ("weekly" in schedule) return weeklySlot(now, schedule, timeZone);
  return dailySlot(now, schedule, timeZone);
}

/** "17:00" -> { hour: 17, minute: 0 }; falls back on anything malformed. */
export function parseTime(value: string | undefined, fallback: { hour: number; minute: number }): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim());
  if (!m) return fallback;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  return hour < 24 && minute < 60 ? { hour, minute } : fallback;
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hhmm = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

/** "Daily at 08:00, except Fri and Sat" / "Thursdays at 17:00" / "Every 30 minutes" — for the Jobs page. */
export function describeSchedule(schedule: JobSchedule): string {
  if ("everyMinutes" in schedule) return `Every ${schedule.everyMinutes} minutes`;
  if ("weekly" in schedule) return `${WEEKDAY_NAMES[schedule.weekday]}s at ${hhmm(schedule.hour, schedule.minute)}`;
  const skip = schedule.skipWeekdays?.length ? `, except ${schedule.skipWeekdays.map((d) => WEEKDAY_NAMES[d].slice(0, 3)).join(" and ")}` : "";
  return `Daily at ${hhmm(schedule.hour, schedule.minute)}${skip}`;
}
