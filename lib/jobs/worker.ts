import "server-only";
import { hostname } from "node:os";
import { prisma } from "@/lib/prisma";
import { tick } from "@/lib/jobs/runner";
import { buildInfo } from "@/lib/build-info";
import { WORKER_HEARTBEAT_KEY, WORKER_HEARTBEAT_MS, type WorkerHeartbeat } from "@/lib/jobs/worker-status";

// The jobs worker: runs the scheduled jobs in its own process, so restarting
// or redeploying the web app never stops a job half way. Started by
// scripts/jobs-worker.ts (built to dist/jobs-worker.cjs). It calls the same
// tick() as the in-app scheduler, and JobRun claims keep each run to one, so
// it can run alongside JOBS_ENABLED=true during the switch-over.

const TICK_MS = 60_000;
const FIRST_TICK_MS = 5_000;
/** How long a stop waits for the running job before giving up; a crashed run is retried after 30 minutes. */
export const SHUTDOWN_WAIT_MS = 10 * 60_000;

type Log = (line: string) => void;

export function startJobsWorker(options: { log?: Log; warn?: Log; tickMs?: number; firstTickMs?: number } = {}) {
  const log = options.log ?? ((l) => console.log(`[jobs-worker] ${l}`));
  const warn = options.warn ?? ((l) => console.warn(`[jobs-worker] ${l}`));
  const tickMs = options.tickMs ?? TICK_MS;
  const beat: WorkerHeartbeat = { host: hostname(), pid: process.pid, commit: buildInfo().commit, startedAt: new Date().toISOString(), stoppedAt: null };

  let stopping = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;

  const heartbeat = (value: WorkerHeartbeat) =>
    prisma.appSetting.upsert({ where: { key: WORKER_HEARTBEAT_KEY }, create: { key: WORKER_HEARTBEAT_KEY, value }, update: { value } });
  const beatNow = async () => {
    try {
      await heartbeat(beat);
    } catch (err) {
      warn(`heartbeat failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  // Its own timer, so a long job doesn't make the worker look stopped and
  // hand the jobs back to the web app.
  void beatNow();
  const beatTimer = setInterval(() => void beatNow(), WORKER_HEARTBEAT_MS);

  const once = async () => {
    try {
      for (const o of await tick(new Date(), { shouldStop: () => stopping })) {
        if (o.status !== "SKIPPED") log(`${o.job}: ${o.status} — ${o.message}`);
      }
    } catch (err) {
      warn(`tick failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Ticks never overlap: the next one is set when this one ends, so a long
  // job delays the next tick instead of running beside it.
  const loop = async () => {
    if (stopping) return;
    running = once();
    await running;
    running = null;
    if (!stopping) timer = setTimeout(loop, tickMs);
  };

  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    if (timer) clearTimeout(timer);
    clearInterval(beatTimer);
    if (running) {
      log(`${signal}: waiting for the running job to finish (up to ${SHUTDOWN_WAIT_MS / 60_000} minutes)`);
      const finished = await Promise.race([running.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), SHUTDOWN_WAIT_MS).unref())]);
      if (!finished) warn("gave up waiting; the unfinished run is retried after 30 minutes");
    }
    try {
      await heartbeat({ ...beat, stoppedAt: new Date().toISOString() });
    } catch {
      // the database may be the reason we're stopping
    }
    await prisma.$disconnect().catch(() => undefined);
    log(`${signal}: stopped`);
  };

  log(`started on ${beat.host}, process ${beat.pid}, build ${beat.commit}; jobs tick every ${Math.round(tickMs / 1000)} s`);
  timer = setTimeout(loop, options.firstTickMs ?? FIRST_TICK_MS);
  return { stop };
}
