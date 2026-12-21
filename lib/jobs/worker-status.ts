// What Settings → Jobs & Email says about who runs the scheduled jobs: the jobs
// worker (dist/jobs-worker.cjs, its heartbeat in AppSetting), the web app
// itself (JOBS_ENABLED=true), both during a switch-over, or nobody. Pure, so
// it can be tested; lib/jobs/worker.ts writes the heartbeat.

export const WORKER_HEARTBEAT_KEY = "jobs.worker";

/** How often the worker records its heartbeat, on its own timer (a long job doesn't delay it). */
export const WORKER_HEARTBEAT_MS = 30_000;
/** A heartbeat older than this means the worker has stopped or hangs. */
export const WORKER_STALE_MS = 3 * 60_000;

export type WorkerHeartbeat = {
  host: string;
  pid: number;
  commit: string;
  startedAt: string;
  /** Set when it stopped cleanly. */
  stoppedAt?: string | null;
};

export function parseHeartbeat(value: unknown): WorkerHeartbeat | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.host !== "string" || typeof v.pid !== "number" || typeof v.commit !== "string" || typeof v.startedAt !== "string") return null;
  return { host: v.host, pid: v.pid, commit: v.commit, startedAt: v.startedAt, stoppedAt: typeof v.stoppedAt === "string" ? v.stoppedAt : null };
}

/**
 * The worker is running: its last heartbeat is recent and it didn't say it
 * stopped. While it is, the web app's own scheduler stands aside
 * (app/api/jobs/tick/route.ts) and takes over again if it goes quiet.
 */
export function isWorkerAlive(heartbeat: WorkerHeartbeat | null, heartbeatAt: Date | null, now: Date): boolean {
  return !!heartbeat && !!heartbeatAt && !heartbeat.stoppedAt && now.getTime() - heartbeatAt.getTime() <= WORKER_STALE_MS;
}

export type SchedulerStatus = {
  tone: "ok" | "warn" | "bad";
  headline: string;
  notes: string[];
};

export function schedulerStatus(input: {
  webJobsEnabled: boolean;
  webCommit: string;
  heartbeat: WorkerHeartbeat | null;
  heartbeatAt: Date | null;
  now: Date;
  ago: (d: Date) => string;
}): SchedulerStatus {
  const { heartbeat: hb, heartbeatAt, now } = input;
  const alive = isWorkerAlive(hb, heartbeatAt, now);
  const notes: string[] = [];

  if (alive && hb && heartbeatAt) {
    notes.push(`Worker on ${hb.host} (process ${hb.pid}), running since ${input.ago(new Date(hb.startedAt))}, last seen ${input.ago(heartbeatAt)}.`);
    const oldBuild = hb.commit !== "unknown" && input.webCommit !== "unknown" && hb.commit !== input.webCommit;
    if (oldBuild) notes.push(`The worker runs build ${hb.commit}, the web app ${input.webCommit}: restart the worker so jobs use the new code.`);
    if (input.webJobsEnabled) notes.push("The web app's own scheduler (JOBS_ENABLED=true) stands aside while the worker runs, and takes over if it stops.");
    return { tone: oldBuild ? "warn" : "ok", headline: "On: the jobs worker runs them on schedule.", notes };
  }

  if (hb && heartbeatAt) {
    notes.push(
      hb.stoppedAt
        ? `The jobs worker on ${hb.host} stopped ${input.ago(new Date(hb.stoppedAt))}.`
        : `The jobs worker on ${hb.host} was last seen ${input.ago(heartbeatAt)}. Check it with pm2 list (or docker compose ps).`
    );
  }
  if (input.webJobsEnabled) {
    return { tone: hb ? "warn" : "ok", headline: "On: the web app runs them on schedule (JOBS_ENABLED=true).", notes };
  }
  return {
    tone: hb ? "bad" : "warn",
    headline: "Off: nothing runs the jobs on schedule. Start the jobs worker (README, Background jobs). You can still run them by hand below.",
    notes,
  };
}
