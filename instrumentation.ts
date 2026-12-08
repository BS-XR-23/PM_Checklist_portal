// Next.js calls register() once when the server starts. The job scheduler is
// opt-in (JOBS_ENABLED=true, set in docker-compose.yml) so a local `npm run
// dev` never sends email or writes alerts — local .env can point at a shared
// database.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.JOBS_ENABLED !== "true") return;
  const { startJobTicker } = await import("./lib/jobs/ticker");
  startJobTicker();
}
