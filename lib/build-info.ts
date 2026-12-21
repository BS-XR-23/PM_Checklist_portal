// The build this server runs (filled in at build time by next.config.mjs),
// for Settings → Jobs & Email.

export type BuildInfo = { commit: string; branch: string; subject: string; commitDate: Date | null; builtAt: Date | null };

const when = (iso: string | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

export function buildInfo(): BuildInfo {
  return {
    // Each read is spelled out: Next replaces these exact names at build time.
    commit: process.env.BUILD_COMMIT || "unknown",
    branch: process.env.BUILD_BRANCH || "",
    subject: process.env.BUILD_SUBJECT || "",
    commitDate: when(process.env.BUILD_COMMIT_DATE),
    builtAt: when(process.env.BUILD_TIME),
  };
}
