// The in-process scheduler, started from instrumentation.ts when
// JOBS_ENABLED=true. It only pings the app's own /api/jobs/tick route once a
// minute; the route does the work. That keeps job code inside normal Next.js
// route bundling (where server-only modules load), and means an external
// cron (`curl -X POST -H "x-job-secret: …" …/api/jobs/tick`) can drive the
// same jobs instead if JOBS_ENABLED is left off.
//
// Deliberately imports nothing from the app: it runs before the server is up.

const TICK_MS = 60_000;
const FIRST_TICK_MS = 20_000;

declare global {
  // eslint-disable-next-line no-var
  var __pmJobTicker: ReturnType<typeof setInterval> | undefined;
}

export function jobSecret(): string | undefined {
  return process.env.JOB_SECRET || process.env.NEXTAUTH_SECRET;
}

export function startJobTicker() {
  if (globalThis.__pmJobTicker) return;
  const secret = jobSecret();
  if (!secret) {
    console.warn("[jobs] JOBS_ENABLED is true but no JOB_SECRET or NEXTAUTH_SECRET is set; the scheduler is off.");
    return;
  }
  const url = `http://127.0.0.1:${process.env.PORT || 3000}/api/jobs/tick`;

  const ping = async () => {
    try {
      const res = await fetch(url, { method: "POST", headers: { "x-job-secret": secret } });
      if (!res.ok) console.warn(`[jobs] tick returned HTTP ${res.status}`);
      else {
        const body = (await res.json()) as { outcomes?: { job: string; status: string; message: string }[] };
        for (const o of body.outcomes ?? []) if (o.status !== "SKIPPED") console.log(`[jobs] ${o.job}: ${o.status} — ${o.message}`);
      }
    } catch (err) {
      console.warn(`[jobs] tick failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  setTimeout(ping, FIRST_TICK_MS);
  globalThis.__pmJobTicker = setInterval(ping, TICK_MS);
  console.log("[jobs] scheduler started (ticks every minute)");
}
