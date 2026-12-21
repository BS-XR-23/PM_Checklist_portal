import { readdirSync } from "node:fs";
import { withSentryConfig } from "@sentry/nextjs/config";
import { buildValues } from "./scripts/build-values.mjs";

const build = {
  // Which code this build is (commit, branch, …), for Settings → Jobs & Email.
  ...buildValues(),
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
    // Evidence files (10 MB max, lib/evidence-files-core.ts) and Jira/register
    // imports are uploaded through server actions, whose default limit is 1 MB.
    serverActions: { bodySizeLimit: "12mb" },
    // proxy.ts makes Next buffer each request body, and it cuts off whatever is
    // past this (10 MB by default). Keep it at least the limit above.
    proxyClientMaxBodySize: "12mb",
  },
  // docs/USER_GUIDE.md is the in-app help (lib/help.ts), built into the app as
  // text: the Docker image has no docs folder to read it from.
  turbopack: { rules: { "*.md": { type: "raw" } } },
  // Reminders became My Work; links in emails already sent still land.
  async redirects() {
    return [
      { source: "/notifications", destination: "/my-work", permanent: true },
      // The Development checklist moved from Delivery to the Checklist tab.
      { source: "/projects/:projectId/delivery/checklist", destination: "/projects/:projectId/checklist/dev", permanent: true },
      // The Super Admin's tools became tabs of the one Settings page.
      { source: "/admin/settings", destination: "/settings/general", permanent: true },
      ...["project-roles", "checklist-template", "integrations", "jobs", "audit-log"].map((s) => ({ source: `/admin/${s}`, destination: `/settings/${s}`, permanent: true })),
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
      // Its navigation hook is for tracing, which is left out.
      suppressOnRouterTransitionStartWarning: true,
      // Errors only (lib/error-tracking-core.ts), so the tracing code is left out.
      bundleSizeOptimizations: { excludeDebugStatements: true, excludeTracing: true },
    })
  : nextConfig;
