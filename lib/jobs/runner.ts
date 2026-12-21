import { syncAllStaffingAccess } from "@/lib/staffing-access";
import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { slotFor, parseTime, parseWeekdays, DEFAULT_TIME_ZONE, type JobSchedule } from "@/lib/jobs/clock";
import { runDailyDigest } from "@/lib/jobs/daily-digest";
import { runOverdueAlerts } from "@/lib/jobs/overdue-alerts";
import { runAutoFlags } from "@/lib/jobs/auto-flags";
import { runChecklistRules } from "@/lib/checklist-rules";
import { runWeeklyStatusReports } from "@/lib/status-report-service";
import { runHealthSnapshots } from "@/lib/health-snapshot";
import { runHealthWarnings } from "@/lib/jobs/health-warnings";
import { runJiraSyncs } from "@/lib/integrations/jira-sync";
import { runMeetingSyncs } from "@/lib/integrations/outlook-meetings";
import { pruneSyncLogs } from "@/lib/integrations/store";
import { runFileStorageMove } from "@/lib/file-storage";
import { reportError } from "@/lib/error-tracking";

export type JobDefinition = {
  name: string;
  label: string;
  description: string;
  schedule: JobSchedule;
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
  {
    name: "checklist-rules",
    label: "Auto-complete checklist items",
    description: "Completes checklist items whose evidence is already in the portal (PM Plan, WBS, estimates, backlog plan, production deploy).",
    schedule: { everyMinutes: 30 },
    run: () => runChecklistRules(),
  },
  {
    name: "auto-flags",
    label: "Automatic risks and action items",
    description: "Raises a schedule risk when SPI drops below 0.90, and action items to chase overdue dependencies and to invoice completed milestones.",
    schedule: { hour: 7, minute: 45 },
    run: () => runAutoFlags(),
  },
  {
    name: "weekly-status-report",
    label: "Weekly status reports",
    description: "Makes each active project's status report for the last 7 days and emails it to its PMs.",
    // Thursday 17:00 by default: the last working day of the Bangladesh week.
    schedule: { weekly: true, weekday: weekdayFromEnv(process.env.STATUS_REPORT_WEEKDAY, 4), ...parseTime(process.env.STATUS_REPORT_TIME, { hour: 17, minute: 0 }) },
    run: () => runWeeklyStatusReports(),
  },
  {
    name: "health-snapshot",
    label: "Weekly health snapshot",
    description: "Saves each active project's health (RAG, SPI, Governance %, Delivery %, open high risks, overdue items) for the week, for health trends.",
    // Thursday 18:00: end of the Bangladesh working week, after the status reports.
    schedule: { weekly: true, weekday: 4, hour: 18, minute: 0 },
    run: () => runHealthSnapshots(new Date(), jobTimeZone()),
  },
  {
    name: "health-warnings",
    label: "Health early warnings",
    description: "Alerts a project's PMs and the Portfolio's viewers when SPI falls three sprints in a row, or health gets worse two weeks running.",
    // Working days only, like the digest: Thursday's snapshot is read on Sunday.
    schedule: { hour: 7, minute: 50, skipWeekdays: parseWeekdays(process.env.DIGEST_SKIP_WEEKDAYS ?? "5,6") },
    run: () => runHealthWarnings(new Date(), jobTimeZone()),
  },
  {
    name: "jira-sync",
    label: "Jira sync",
    description: "Reads each connected project's Jira issues and sprints and updates its WBS tasks (Setup → Integrations).",
    schedule: { everyMinutes: 15 },
    run: () => runJiraSyncs(),
  },
  {
    name: "outlook-meetings",
    label: "Meeting evidence from Outlook",
    description: "Logs finished Outlook meetings named after the project and a ceremony (\"Sprint review – Project\") on the matching recurring checklist item.",
    schedule: { everyMinutes: 60 },
    run: () => runMeetingSyncs(),
  },
  {
    name: "staffing-access",
    label: "Access from staffing plans",
    description: "Ends portal access whose staffing dates have passed and gives it to Team member and PM accounts newly on a staffing plan. Access is also checked against the dates on every request.",
    schedule: { hour: 0, minute: 30 },
    run: () => syncAllStaffingAccess(),
  },
  {
    name: "integration-log-cleanup",
    label: "Integration log clean-up",
    description: "Removes quiet scheduled sync lines after 7 days and all sync lines after 90 days.",
    schedule: { hour: 3, minute: 15 },
    run: async () => `Removed ${await pruneSyncLogs()} old sync log line(s).`,
  },
  {
    name: "file-storage",
    label: "Move files to Storage",
    description: "Moves evidence files and generated reports still kept in the database to Supabase Storage, checking each copy before clearing the database's. Does nothing until Storage is set up.",
    schedule: { everyMinutes: 15 },
    run: () => runFileStorageMove(),
  },
];

function weekdayFromEnv(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value !== undefined && value !== "" && Number.isInteger(n) && n >= 0 && n <= 6 ? n : fallback;
}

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
    await reportError(err, { tags: { job: job.name, trigger }, extra: { runKey } });
    return { job: job.name, runKey, status: "FAILED", message };
  }
}

// Slots already finished in this process — saves a DB round trip per job on
// every minute's tick once today's run is done.
const finishedSlots = new Set<string>();

/**
 * Runs every job whose slot (daily, weekly or interval) is due and not yet
 * done. Called once a minute by the ticker or the jobs worker. `shouldStop`
 * lets the worker stop between jobs; the ones not reached run next time.
 */
export async function tick(now: Date = new Date(), options: { shouldStop?: () => boolean } = {}): Promise<RunOutcome[]> {
  const outcomes: RunOutcome[] = [];
  for (const job of JOBS) {
    if (options.shouldStop?.()) break;
    const slot = slotFor(now, job.schedule, jobTimeZone());
    const key = `${job.name}|${slot.runKey}`;
    if (!slot.due || finishedSlots.has(key)) continue;
    const outcome = await runJob(job, slot.runKey, "schedule", now);
    if (outcome.status === "SUCCESS" || outcome.message === "Already success") {
      if (finishedSlots.size > 2000) finishedSlots.clear(); // interval jobs add a key per window
      finishedSlots.add(key);
    }
    outcomes.push(outcome);
  }
  return outcomes;
}

export function findJob(name: string): JobDefinition | undefined {
  return JOBS.find((j) => j.name === name);
}
