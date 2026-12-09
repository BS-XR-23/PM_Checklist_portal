/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lets a local production-mode server (`start:local`) build into its own
  // directory so it doesn't collide with `next dev`'s .next cache when both
  // run at once (dev and build write incompatible formats to the same dir).
  distDir: process.env.NEXT_DIST_DIR || ".next",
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

export default nextConfig;
