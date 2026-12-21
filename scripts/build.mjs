#!/usr/bin/env node
// `npm run build`: applies pending database migrations, then builds the app.
//
// The deploy server's update script is fixed (git pull, npm i, prisma
// generate, npm run build, pm2 restart) and has no migrate step, so new code
// went live on 10 Dec 2026 against an old database and every page failed.
// Migrating here, before `next build`, means a failed migration stops the
// update while the previous build is still in place, so the site keeps
// running the old code on the old database instead of half of each.
//
// It only migrates where that's wanted. It skips:
//   - CI (CI=true): the smoke job builds against staging and must never migrate it;
//   - no database configured (the Docker image build has no .env; the
//     container migrates on start in docker-entrypoint.sh instead);
//   - any branch but main, so building a feature branch never applies its
//     unreleased migrations;
//   - macOS and Windows unless MIGRATE_ON_BUILD=1: a developer's .env points
//     at the shared database, and a local build must not change it.
// MIGRATE_ON_BUILD=1 forces it on (still not in CI), MIGRATE_ON_BUILD=0 off.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Whether this build should migrate, and why (printed in the build log). */
export function migrationDecision({ env, platform, branch, hasDatabase }) {
  const flag = env.MIGRATE_ON_BUILD;
  if (flag === "0") return { migrate: false, reason: "MIGRATE_ON_BUILD=0" };
  if (env.CI === "true" || env.CI === "1") return { migrate: false, reason: "running in CI" };
  if (!hasDatabase) return { migrate: false, reason: "no DATABASE_URL or DIRECT_URL is set" };
  if (branch !== "main") return { migrate: false, reason: branch ? `on branch ${branch}, not main` : "not on a git branch" };
  if (flag === "1") return { migrate: true, reason: "MIGRATE_ON_BUILD=1" };
  if (platform !== "linux") return { migrate: false, reason: `a ${platform} machine (a developer's); set MIGRATE_ON_BUILD=1 to migrate anyway` };
  return { migrate: true, reason: "server build of main" };
}

/**
 * Whether this build should start or restart the jobs worker under pm2
 * (scripts/pm2-jobs.config.cjs), and why. Same idea as migrating: only the
 * server's build of main does it, so the update script needs no new step.
 * JOBS_WORKER_ON_BUILD=0 turns it off, =1 allows it on macOS/Windows.
 */
export function workerDecision({ env, platform, branch, hasPm2 }) {
  const flag = env.JOBS_WORKER_ON_BUILD;
  if (flag === "0") return { start: false, reason: "JOBS_WORKER_ON_BUILD=0" };
  if (env.CI === "true" || env.CI === "1") return { start: false, reason: "running in CI" };
  if (branch !== "main") return { start: false, reason: branch ? `on branch ${branch}, not main` : "not on a git branch" };
  if (platform !== "linux" && flag !== "1") return { start: false, reason: `a ${platform} machine (a developer's); set JOBS_WORKER_ON_BUILD=1 to start it anyway` };
  if (!hasPm2) return { start: false, reason: "pm2 isn't installed here (Docker uses the compose `jobs` service)" };
  return { start: true, reason: "server build of main" };
}

/** Next.js 16's own minimum. */
const MIN_NODE = [20, 9];

/** What to say when this Node.js is too old to build and run the app; null when it's fine. */
export function nodeProblem(version) {
  const [major, minor] = version.split(".").map(Number);
  if (major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1])) return null;
  return `Node.js ${version} is too old: the portal needs ${MIN_NODE.join(".")} or newer (24 is recommended). Nothing was migrated or built. Install a newer Node.js, then run the update again. See README, "Node.js version".`;
}

function hasPm2() {
  const r = spawnSync("pm2", ["--version"], { stdio: "ignore", shell: process.platform === "win32" });
  return r.status === 0;
}

/** Like run(), but a failure only warns: the web app's update must go on. */
function tryRun(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
  return r.status === 0;
}

function hasDatabaseUrl(env) {
  if (env.DATABASE_URL || env.DIRECT_URL) return true;
  if (!existsSync(".env")) return false;
  return /^\s*(export\s+)?(DATABASE_URL|DIRECT_URL)\s*=\s*\S/m.test(readFileSync(".env", "utf8"));
}

function currentBranch() {
  const r = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" });
  const name = r.status === 0 ? r.stdout.trim() : "";
  return name && name !== "HEAD" ? name : null;
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // First, so an old server stops here with its database and build untouched.
  const problem = nodeProblem(process.versions.node);
  if (problem) {
    console.error(`> ${problem}`);
    process.exit(1);
  }
  const decision = migrationDecision({ env: process.env, platform: process.platform, branch: currentBranch(), hasDatabase: hasDatabaseUrl(process.env) });
  if (decision.migrate) {
    console.log(`> Applying database migrations (${decision.reason})`);
    run("npx", ["prisma", "migrate", "deploy"]);
  } else {
    console.log(`> Skipping database migrations: ${decision.reason}`);
  }
  run("npx", ["next", "build"]);
  // The jobs worker (README, "Background jobs"), from the same code.
  run("node", ["scripts/build-worker.mjs"]);

  const worker = workerDecision({ env: process.env, platform: process.platform, branch: currentBranch(), hasPm2: hasPm2() });
  if (worker.start) {
    console.log(`> Starting or restarting the jobs worker under pm2 (${worker.reason}); a running job finishes first`);
    const ok = tryRun("pm2", ["startOrRestart", "scripts/pm2-jobs.config.cjs"]) && tryRun("pm2", ["save"]);
    if (!ok) console.warn("> The jobs worker didn't start; the web app's scheduler (JOBS_ENABLED=true) keeps running the jobs. See README, Background jobs.");
  } else {
    console.log(`> Not starting the jobs worker: ${worker.reason}`);
  }
}
