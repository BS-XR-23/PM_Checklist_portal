// Releases from the pipeline (Phase 4): what a deploy step sends and how it
// maps onto a Release. Pure (no DB) — tested in pipeline-core.test.ts; the
// endpoints are app/api/integrations/pipeline/*.

import type { ReleaseType } from "@prisma/client";

export type ReleaseEvent = {
  version: string;
  name: string | null;
  environment: string | null;
  type: ReleaseType | null;
  deploymentStatus: string | null;
  buildNumber: string | null;
  notes: string | null;
  date: Date | null;
};

const RELEASE_TYPES: ReleaseType[] = ["INTERNAL", "DEVELOPMENT", "QA", "STAGING", "UAT", "PRODUCTION", "HOTFIX"];

const text = (v: unknown, max: number): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) return String(v).slice(0, max);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

/** The release type from an explicit type, else from the environment name. */
export function releaseTypeFor(type: string | null, environment: string | null): ReleaseType | null {
  const t = (type ?? "").trim().toUpperCase();
  if ((RELEASE_TYPES as string[]).includes(t)) return t as ReleaseType;
  const e = (environment ?? "").trim().toLowerCase();
  if (!e) return null;
  if (/hotfix/.test(e)) return "HOTFIX";
  if (/pre-?prod/.test(e)) return "STAGING";
  if (/^(prod|production|live)\b|production/.test(e)) return "PRODUCTION";
  if (/stag/.test(e)) return "STAGING";
  if (/uat|acceptance/.test(e)) return "UAT";
  if (/^qa\b|test/.test(e)) return "QA";
  if (/^dev|development/.test(e)) return "DEVELOPMENT";
  return "INTERNAL";
}

/** A pipeline's word for the deploy outcome → the release's Deployment Status. */
export function deploymentStatusFor(status: string | null): string | null {
  const s = (status ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (!s) return null;
  if (["success", "succeeded", "successful", "deployed", "completed", "done", "passed"].includes(s)) return "Deployed";
  if (["started", "running", "inprogress", "pending", "queued", "deploying"].includes(s)) return "In Progress";
  if (["failed", "failure", "error", "errored", "cancelled", "canceled"].includes(s)) return "Failed";
  if (["rolledback", "rollback", "reverted"].includes(s)) return "Rolled Back";
  if (s === "planned") return "Planned";
  return null;
}

/** Checks a deploy step's JSON. Returns the event, or what's wrong with it. */
export function parseReleaseEvent(body: unknown): { event: ReleaseEvent } | { error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Send a JSON object." };
  const o = body as Record<string, unknown>;
  const version = text(o.version, 60);
  if (!version) return { error: "`version` is required (for example \"1.4.0\")." };
  const environment = text(o.environment, 60);
  const rawStatus = text(o.status, 40);
  const deploymentStatus = deploymentStatusFor(rawStatus);
  if (rawStatus && !deploymentStatus) return { error: `Unknown status "${rawStatus}". Use started, succeeded, failed or rolled_back.` };
  const rawType = text(o.type, 20);
  const type = releaseTypeFor(rawType, environment);
  if (rawType && !(RELEASE_TYPES as string[]).includes(rawType.toUpperCase())) return { error: `Unknown type "${rawType}". Use one of ${RELEASE_TYPES.join(", ")}.` };
  let date: Date | null = null;
  const rawDate = text(o.date, 40);
  if (rawDate) {
    const d = new Date(rawDate);
    if (Number.isNaN(d.getTime())) return { error: "`date` must be an ISO date, for example 2026-12-10T09:30:00Z." };
    date = d;
  }
  const notes = [text(o.notes, 4000), text(o.commit, 80) && `Commit ${text(o.commit, 80)}`, text(o.url, 500) && `Pipeline run: ${text(o.url, 500)}`].filter(Boolean).join("\n");
  return {
    event: {
      version,
      name: text(o.name, 200),
      environment,
      type,
      deploymentStatus,
      buildNumber: text(o.build ?? o.buildNumber, 100),
      notes: notes || null,
      date,
    },
  };
}

type ExistingRelease = { name: string; type: ReleaseType; environment: string | null; deploymentStatus: string; buildNumber: string | null; releaseDate: Date | null; releaseNotes: string | null };

/** The fields to write: a new release gets defaults; an existing one changes only what the event says. */
export function releaseChanges(event: ReleaseEvent, existing: ExistingRelease | null, now: Date): Record<string, unknown> {
  const deployed = event.deploymentStatus === "Deployed";
  const releaseDate = event.date ?? (deployed ? now : null);
  if (!existing) {
    return {
      name: event.name ?? `Release ${event.version}`,
      type: event.type ?? "INTERNAL",
      environment: event.environment,
      deploymentStatus: event.deploymentStatus ?? "In Progress",
      buildNumber: event.buildNumber,
      releaseNotes: event.notes,
      releaseDate,
    };
  }
  const out: Record<string, unknown> = {};
  if (event.name && event.name !== existing.name) out.name = event.name;
  if (event.type && event.type !== existing.type) out.type = event.type;
  if (event.environment && event.environment !== existing.environment) out.environment = event.environment;
  if (event.deploymentStatus && event.deploymentStatus !== existing.deploymentStatus) out.deploymentStatus = event.deploymentStatus;
  if (event.buildNumber && event.buildNumber !== existing.buildNumber) out.buildNumber = event.buildNumber;
  if (event.notes && !(existing.releaseNotes ?? "").includes(event.notes)) out.releaseNotes = [existing.releaseNotes, event.notes].filter(Boolean).join("\n\n");
  // The date it went out: set on the first successful deploy (or when the pipeline says).
  if (event.date) out.releaseDate = event.date;
  else if (deployed && !existing.releaseDate) out.releaseDate = now;
  return out;
}
