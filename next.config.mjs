import { execSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { withSentryConfig } from "@sentry/nextjs/config";

// Which code this build is: shown on Admin → Jobs & Email, so an admin can
// tell whether the server has a release without logging in to it. Read from
// git when the server builds; "unknown" where there's no git (the Docker
// image), unless BUILD_COMMIT etc. are set for the build.
function git(args) {
  try {
    return execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}
const build = {
  BUILD_COMMIT: process.env.BUILD_COMMIT || git("rev-parse --short HEAD") || "unknown",
  BUILD_BRANCH: process.env.BUILD_BRANCH || git("rev-parse --abbrev-ref HEAD"),
  BUILD_SUBJECT: process.env.BUILD_SUBJECT || git("log -1 --format=%s"),
  BUILD_COMMIT_DATE: process.env.BUILD_COMMIT_DATE || git("log -1 --format=%cI"),
  BUILD_TIME: new Date().toISOString(),
  // What /api/health compares the database with: this code's migrations.
  BUILD_MIGRATIONS: readdirSync("prisma/migrations", { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .join(","),
  // Error tracking's DSN, always defined (empty when unset) so the build can
  // drop the error-tracking code entirely when it's off.
  NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN || "",
};

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lets a local production-mode server (`start:local`) build into its own
  // directory so it doesn't collide with `next dev`'s .next cache when both
  // run at once (dev and build write incompatible formats to the same dir).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  env: build,
  experimental: {
    // instrumentation.ts starts the background job scheduler (JOBS_ENABLED=true).
    instrumentationHook: true,
    // Evidence files (10 MB max, lib/evidence-files-core.ts) and Jira/register
    // imports are uploaded through server actions, whose default limit is 1 MB.
    serverActions: { bodySizeLimit: "12mb" },
  },
  // Reminders became My Work; links in emails already sent still land.
  async redirects() {
    return [
      { source: "/notifications", destination: "/my-work", permanent: true },
      // The Development checklist moved from Delivery to the Checklist tab.
      { source: "/projects/:projectId/delivery/checklist", destination: "/projects/:projectId/checklist/dev", permanent: true },
    ];
  },
};

// Error tracking (Sentry or GlitchTip) is built in only when
// NEXT_PUBLIC_SENTRY_DSN is set at build time; without it the build and the
// pages are exactly as before. Source maps are uploaded only when
// SENTRY_AUTH_TOKEN (plus SENTRY_ORG, SENTRY_PROJECT, and SENTRY_URL for
// GlitchTip or a self-hosted Sentry) is set too. See README, "Error tracking".
export default process.env.NEXT_PUBLIC_SENTRY_DSN
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      sentryUrl: process.env.SENTRY_URL,
      sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
      widenClientFileUpload: true,
      silent: !process.env.CI,
      telemetry: false,
      // Errors only (lib/error-tracking-core.ts), so the tracing code is left out.
      bundleSizeOptimizations: { excludeDebugStatements: true, excludeTracing: true },
    })
  : nextConfig;
