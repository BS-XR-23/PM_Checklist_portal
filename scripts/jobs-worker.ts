// Entry point of the jobs worker (lib/jobs/worker.ts). `npm run build`
// bundles it to dist/jobs-worker.cjs (scripts/build-worker.mjs); start that
// with pm2 or the docker compose `jobs` service. README, "Background jobs".
import { loadEnvConfig } from "@next/env";

async function main() {
  // Same settings as `next start`: production mode and the same .env files.
  // Loaded before the app code, which reads some settings when it loads.
  (process.env as Record<string, string>).NODE_ENV ??= "production";
  loadEnvConfig(process.cwd(), false, { info: () => undefined, error: console.error });

  // A developer's .env points at the shared database; a worker started there
  // would send real emails and alerts. Servers run Linux (also in Docker).
  if (process.platform !== "linux" && process.env.JOBS_WORKER_ALLOW_LOCAL !== "1") {
    console.error(`[jobs-worker] refusing to start on ${process.platform}: it would run real jobs against the database in .env. Set JOBS_WORKER_ALLOW_LOCAL=1 to start it anyway.`);
    process.exit(1);
  }

  if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
    const Sentry = await import("@sentry/nextjs");
    const { sentryOptions } = await import("../lib/error-tracking-core");
    Sentry.init({ ...sentryOptions(), integrations: [Sentry.captureConsoleIntegration({ levels: ["error"] })] });
  }

  const { startJobsWorker } = await import("../lib/jobs/worker");
  const worker = startJobsWorker();
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      void worker.stop(signal).then(() => process.exit(0));
    });
  }
}

main().catch((err) => {
  console.error("[jobs-worker] failed to start:", err);
  process.exit(1);
});
