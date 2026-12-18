// Next.js calls register() once when the server starts. The job scheduler is
// opt-in (JOBS_ENABLED=true, set in docker-compose.yml) so a local `npm run
// dev` never sends email or writes alerts — local .env can point at a shared
// database.
export async function register() {
  // Error tracking, only when a DSN was set for the build (docs: README, "Error tracking").
  if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
    if (process.env.NEXT_RUNTIME === "nodejs") await import("./sentry.server.config");
    if (process.env.NEXT_RUNTIME === "edge") await import("./sentry.edge.config");
  }
  // Written as one condition so the build drops it from production and the edge bundle.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "development") {
    const { startLeftoverGuard } = await import("./lib/dev-leftover-guard");
    startLeftoverGuard();
  }
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.JOBS_ENABLED !== "true") return;
  const { startJobTicker } = await import("./lib/jobs/ticker");
  startJobTicker();
}
