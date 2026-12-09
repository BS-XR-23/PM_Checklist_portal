import "server-only";
import { Prisma, type ProjectIntegration } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notify, projectPmUserIds } from "@/lib/notify";
import type { IntegrationKind, SyncStatus } from "@/lib/integrations/core";

// Integration rows and the sync log (Phase 4): every sync, webhook and
// pipeline call writes one log line with what it changed or why it failed,
// and the integration keeps its latest outcome for the settings page.

export async function getIntegration(projectId: string, kind: IntegrationKind): Promise<ProjectIntegration | null> {
  return prisma.projectIntegration.findUnique({ where: { projectId_kind: { projectId, kind } } });
}

/** The integration row, created (switched off) on first use. */
export async function ensureIntegration(projectId: string, kind: IntegrationKind): Promise<ProjectIntegration> {
  return prisma.projectIntegration.upsert({ where: { projectId_kind: { projectId, kind } }, create: { projectId, kind }, update: {} });
}

export type SyncOutcome = { status: SyncStatus; message: string; changes?: number; errors?: string[] };

const MAX_ERRORS = 50;

/**
 * Runs one sync step and records it. A thrown error becomes a FAILED line;
 * the step never throws to its caller (a job, a webhook), so one project's
 * broken settings can't stop the others. The PMs get one alert per day while
 * it keeps failing.
 */
export async function recordSync(
  integration: Pick<ProjectIntegration, "id" | "projectId" | "kind">,
  action: string,
  trigger: string,
  step: () => Promise<SyncOutcome>
): Promise<SyncOutcome & { logId: string }> {
  const log = await prisma.integrationSyncLog.create({
    data: { integrationId: integration.id, projectId: integration.projectId, kind: integration.kind, action, trigger, status: "FAILED", message: "Running…" },
    select: { id: true },
  });
  let outcome: SyncOutcome;
  try {
    outcome = await step();
  } catch (err) {
    outcome = { status: "FAILED", message: err instanceof Error ? err.message : String(err) };
  }
  const errors = (outcome.errors ?? []).slice(0, MAX_ERRORS);
  const now = new Date();
  await prisma.integrationSyncLog.update({
    where: { id: log.id },
    data: { status: outcome.status, message: outcome.message.slice(0, 2000), changes: outcome.changes ?? 0, errors: errors as Prisma.InputJsonValue, finishedAt: now },
  });
  await prisma.projectIntegration.update({
    where: { id: integration.id },
    data: { lastSyncAt: now, lastStatus: outcome.status, lastMessage: outcome.message.slice(0, 500) },
  });

  if (outcome.status === "FAILED") {
    try {
      await notify({
        userIds: await projectPmUserIds(integration.projectId),
        projectId: integration.projectId,
        type: "INTEGRATION_FAILED",
        title: `${labelFor(integration.kind)} ${action} failed`,
        body: outcome.message.slice(0, 300),
        href: `/projects/${integration.projectId}/setup/integrations`,
        dedupeKey: `integration-failed:${integration.id}:${action}:${now.toISOString().slice(0, 10)}`,
      });
    } catch (err) {
      console.error("[integrations] could not alert about a failed sync", err);
    }
  }
  return { ...outcome, errors, logId: log.id };
}

function labelFor(kind: string): string {
  return kind === "JIRA" ? "Jira" : kind === "MICROSOFT" ? "Microsoft 365" : kind === "PIPELINE" ? "Pipeline" : kind;
}

/**
 * Keeps the log small: scheduled runs that changed nothing go after 7 days,
 * everything else after 90.
 */
export async function pruneSyncLogs(now = new Date()): Promise<number> {
  const day = 86_400_000;
  const quiet = await prisma.integrationSyncLog.deleteMany({
    where: { trigger: "schedule", status: "SUCCESS", changes: 0, startedAt: { lt: new Date(now.getTime() - 7 * day) } },
  });
  const old = await prisma.integrationSyncLog.deleteMany({ where: { startedAt: { lt: new Date(now.getTime() - 90 * day) } } });
  return quiet.count + old.count;
}
