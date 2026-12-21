import { execSync } from "node:child_process";

// Which code this build is: shown on Settings → Jobs & Email, so an admin can
// tell whether the server has a release without logging in to it. Read from
// git when the server builds; "unknown" where there's no git (the Docker
// image), unless BUILD_COMMIT etc. are set for the build. Used by
// next.config.mjs and by the jobs worker's build (scripts/build-worker.mjs).
function git(args) {
  try {
    return execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

export function buildValues() {
  return {
    BUILD_COMMIT: process.env.BUILD_COMMIT || git("rev-parse --short HEAD") || "unknown",
    BUILD_BRANCH: process.env.BUILD_BRANCH || git("rev-parse --abbrev-ref HEAD"),
    BUILD_SUBJECT: process.env.BUILD_SUBJECT || git("log -1 --format=%s"),
    BUILD_COMMIT_DATE: process.env.BUILD_COMMIT_DATE || git("log -1 --format=%cI"),
    BUILD_TIME: new Date().toISOString(),
  };
}
