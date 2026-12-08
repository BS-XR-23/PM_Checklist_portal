import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dailySlot, parseWeekdays, DEFAULT_TIME_ZONE, type DailySchedule } from "@/lib/jobs/clock";
import { runDailyDigest } from "@/lib/jobs/daily-digest";
import { runOverdueAlerts } from "@/lib/jobs/overdue-alerts";

export type JobDefinition = {
  name: string;
  label: string;
  description: string;
  schedule: DailySchedule;
  run: () => Promise<string>;
};

// Working days in Bangladesh run Sunday-Thursday, so the digest skips Friday
// and Saturday by default (DIGEST_SKIP_WEEKDAYS, 0 = Sunday). Overdue checks
// run every day so nothing is missed over the weekend.
export const JOBS: JobDefinition[] = [
  {
    name: "overdue-alerts",
    label: "Overdue alerts",
    description: "Alerts PMs when a client milestone or a High/Extreme dependency goes overdue.",
    schedule: { hour: 7, minute: 30 },
    run: () => runOverdueAlerts(),
  },
  {
    name: "daily-digest",
    label: "Daily email digest",
    description: "Emails each opted-in person their overdue and due-soon items.",
    schedule: { hour: 8, minute: 0, skipWeekdays: parseWeekdays(process.env.DIGEST_SKIP_WEEKDAYS ?? "5,6") },
    run: () => runDailyDigest(),
  },
];

export function jobTimeZone(): string {
  return process.env.APP_TIME_ZONE || DEFAULT_TIME_ZONE;
}

const MAX_ATTEMPTS = 3;
const RETRY_AFTER_MS = 10 * 60_000; // a failed run is retried 10 minutes later
const STALE_RUN_MS = 30 * 60_000; // a run still "RUNNING" after 30 minutes crashed

export type RunOutcome = { job: string; runKey: string; status: "SUCCESS" | "FAILED" | "SKIPPED"; message: string };

/**
 * Claims and runs one job slot. The JobRun row's unique (job, runKey) is the
 * lock, so concurrent ticks or app instances run each slot once. A failed or
 * crashed slot is retried on the same row, up to MAX_ATTEMPTS.
 */
export async function runJob(job: JobDefinition, runKey: string, trigger: "schedule" | "manual", now: Date = new Date()): Promise<RunOutcome> {
  let runId: string;
  try {
    runId = (await prisma.jobRun.create({ data: { job: job.name, runKey, trigger }, select: { id: true } })).id;
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    const existing = await prisma.jobRun.findUniqueOrThrow({ where: { job_runKey: { job: job.name, runKey } } });
    const retryable =
      existing.attempt < MAX_ATTEMPTS &&
      ((existing.status === "FAILED" && now.getTime() - (existing.finishedAt ?? existing.startedAt).getTime() >= RETRY_AFTER_MS) ||
        (existing.status === "RUNNING" && now.getTime() - existing.startedAt.getTime() >= STALE_RUN_MS));
    if (!retryable) return { job: job.name, runKey, status: "SKIPPED", message: `Already ${existing.status.toLowerCase()}` };
    // Conditional update = only one claimant wins the retry.
    const claimed = await prisma.jobRun.updateMany({
      where: { id: existing.id, status: existing.status, attempt: existing.attempt },
      data: { status: "RUNNING", attempt: existing.attempt + 1, startedAt: now, finishedAt: null, message: null },
    });
    if (claimed.count === 0) return { job: job.name, runKey, status: "SKIPPED", message: "Claimed by another run" };
    runId = existing.id;
  }

  try {
    const message = await job.run();
    await prisma.jobRun.update({ where: { id: runId }, data: { status: "SUCCESS", message, finishedAt: new Date() } });
    return { job: job.name, runKey, status: "SUCCESS", message };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await prisma.jobRun.update({ where: { id: runId }, data: { status: "FAILED", message: message.slice(0, 2000), finishedAt: new Date() } });
    return { job: job.name, runKey, status: "FAILED", message };
  }
}

// Slots already finished in this process — saves a DB round trip per job on
// every minute's tick once today's run is done.
const finishedSlots = new Set<string>();

/** Runs every job whose daily slot is due and not yet done. Called once a minute by the ticker. */
export async function tick(now: Date = new Date()): Promise<RunOutcome[]> {
  const outcomes: RunOutcome[] = [];
  for (const job of JOBS) {
    const slot = dailySlot(now, job.schedule, jobTimeZone());
    const key = `${job.name}|${slot.runKey}`;
    if (!slot.due || finishedSlots.has(key)) continue;
    const outcome = await runJob(job, slot.runKey, "schedule", now);
    if (outcome.status === "SUCCESS" || outcome.message === "Already success") finishedSlots.add(key);
    outcomes.push(outcome);
  }
  return outcomes;
}

export function findJob(name: string): JobDefinition | undefined {
  return JOBS.find((j) => j.name === name);
}
