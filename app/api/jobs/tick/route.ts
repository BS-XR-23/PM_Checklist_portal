import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { tick } from "@/lib/jobs/runner";
import { WORKER_HEARTBEAT_KEY, isWorkerAlive, parseHeartbeat } from "@/lib/jobs/worker-status";
import { jobSecret } from "@/lib/jobs/ticker";

export const dynamic = "force-dynamic";

function secretMatches(given: string | null): boolean {
  const expected = jobSecret();
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Runs due background jobs. Called once a minute by lib/jobs/ticker.ts, or by an external cron with the same secret. */
export async function POST(req: Request) {
  if (!secretMatches(req.headers.get("x-job-secret"))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  // The jobs worker runs them while it's up (README, "Background jobs"); this
  // scheduler stands aside, and takes over again within a few minutes if the
  // worker stops. Either way each run is claimed once in JobRun.
  const now = new Date();
  const worker = await prisma.appSetting.findUnique({ where: { key: WORKER_HEARTBEAT_KEY } });
  if (isWorkerAlive(parseHeartbeat(worker?.value), worker?.updatedAt ?? null, now)) {
    return NextResponse.json({ outcomes: [], standby: "The jobs worker runs the jobs." });
  }
  const outcomes = await tick(now);
  return NextResponse.json({ outcomes });
}
