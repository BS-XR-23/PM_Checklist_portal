"use server";

// Setup → Integrations (Phase 4). Only the people who can change Setup (the
// project's PM and Super Admin) can connect tools. Secrets never come back
// to the browser: the Jira token is encrypted at rest, and the pipeline and
// webhook tokens are shown once, then only their hash is kept.
//
// These actions return { ok, message } instead of throwing, so the reason
// still reaches the page in a production build (Next.js hides thrown
// messages there).

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isProjectPm, requireModuleWrite, writeAudit, type CurrentUser } from "@/lib/rbac";
import { appBaseUrl } from "@/lib/email";
import { normalizeBaseUrl, readJiraConfig, readMicrosoftConfig, tokenHint, type JiraConfig } from "@/lib/integrations/core";
import { encryptSecret, newToken } from "@/lib/integrations/secrets";
import { ensureIntegration, getIntegration, recordSync } from "@/lib/integrations/store";
import { syncJiraProject, testJiraConnection } from "@/lib/integrations/jira-sync";
import { createProjectWorkspace } from "@/lib/integrations/ms-workspace";
import { syncProjectMeetings } from "@/lib/integrations/outlook-meetings";
import { UserError } from "@/lib/user-error";

export type ActionResult = { ok: boolean; message: string; secret?: string };

async function requireIntegrationAdmin(projectId: string): Promise<CurrentUser> {
  const user = await requireModuleWrite(projectId, "PM_CHECKLIST");
  if (!(await isProjectPm(user, projectId))) throw new UserError("Only the project's PM or a Super Admin can change integrations.");
  return user;
}

const page = (projectId: string) => `/projects/${projectId}/setup/integrations`;
const fail = (message: string): ActionResult => ({ ok: false, message });

async function guarded(projectId: string, fn: (user: CurrentUser) => Promise<ActionResult>): Promise<ActionResult> {
  let user: CurrentUser;
  try {
    user = await requireIntegrationAdmin(projectId);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "You can't change this project's integrations.");
  }
  try {
    const r = await fn(user);
    revalidatePath(page(projectId));
    return r;
  } catch (err) {
    console.error("[integrations] action failed", err);
    return fail(err instanceof Error ? err.message : "Something went wrong.");
  }
}

// --- Jira ---

export type JiraSettingsInput = {
  enabled: boolean;
  deployment: "cloud" | "server";
  baseUrl: string;
  email: string;
  projectKey: string;
  jql: string;
  createTasks: boolean;
  syncSprints: boolean;
  /** Separated by commas. */
  doneStatuses: string;
  /** Blank keeps the saved token. */
  token: string;
};

export async function saveJiraSettings(projectId: string, input: JiraSettingsInput): Promise<ActionResult> {
  return guarded(projectId, async (user) => {
    const base = normalizeBaseUrl(input.baseUrl, process.env.INTEGRATION_ALLOW_HTTP === "true");
    if ("error" in base) return fail(base.error);
    const existing = await ensureIntegration(projectId, "JIRA");
    const before = readJiraConfig(existing.config);
    const next: JiraConfig = readJiraConfig({ ...input, baseUrl: base.url });
    // A different site or Jira type has its own custom field ids: find them again.
    if (before.fields && before.baseUrl === next.baseUrl && before.deployment === next.deployment) next.fields = before.fields;
    const token = input.token.trim();
    if (token.length > 2000) return fail("That token is too long.");
    if (input.enabled && !token && !existing.secret) return fail("Add the API token before switching the sync on.");

    await prisma.projectIntegration.update({
      where: { id: existing.id },
      data: {
        enabled: input.enabled,
        config: next as unknown as Prisma.InputJsonValue,
        ...(token ? { secret: encryptSecret(token) } : {}),
        updatedBy: user.name,
      },
    });
    await writeAudit({
      actor: user,
      projectId,
      action: "update",
      entityType: "ProjectIntegration",
      entityId: existing.id,
      summary: `${input.enabled ? "Saved and switched on" : "Saved"} the Jira sync settings (${next.deployment}, ${next.projectKey || "custom filter"})${token ? "; token replaced" : ""}`,
    });
    return { ok: true, message: input.enabled ? "Saved. Jira syncs every 15 minutes; use Sync now to run it straight away." : "Saved. The sync is off until you switch it on." };
  });
}

export async function testJiraAction(projectId: string): Promise<ActionResult> {
  return guarded(projectId, async () => {
    const integration = await getIntegration(projectId, "JIRA");
    if (!integration) return fail("Save the Jira settings first.");
    const r = await recordSync(integration, "test", "manual", () => testJiraConnection(integration));
    return { ok: r.status !== "FAILED", message: r.message };
  });
}

export async function syncJiraNowAction(projectId: string): Promise<ActionResult> {
  return guarded(projectId, async () => {
    const integration = await getIntegration(projectId, "JIRA");
    if (!integration) return fail("Save the Jira settings first.");
    const r = await syncJiraProject(integration, "manual");
    return { ok: r.status !== "FAILED", message: r.message };
  });
}

export async function newJiraWebhookAction(projectId: string): Promise<ActionResult> {
  return guarded(projectId, async (user) => {
    const integration = await ensureIntegration(projectId, "JIRA");
    const { token, hash } = newToken("jwh");
    await prisma.projectIntegration.update({ where: { id: integration.id }, data: { tokenHash: hash, updatedBy: user.name } });
    await writeAudit({ actor: user, projectId, action: "update", entityType: "ProjectIntegration", entityId: integration.id, summary: "Made a new Jira webhook link (the old one stops working)" });
    return { ok: true, message: "Copy this link into Jira now: it isn't shown again.", secret: `${appBaseUrl()}/api/hooks/jira?token=${token}` };
  });
}

export async function revokeJiraWebhookAction(projectId: string): Promise<ActionResult> {
  return guarded(projectId, async (user) => {
    const integration = await getIntegration(projectId, "JIRA");
    if (!integration?.tokenHash) return fail("There's no webhook link to remove.");
    await prisma.projectIntegration.update({ where: { id: integration.id }, data: { tokenHash: null, updatedBy: user.name } });
    await writeAudit({ actor: user, projectId, action: "update", entityType: "ProjectIntegration", entityId: integration.id, summary: "Removed the Jira webhook link" });
    return { ok: true, message: "Removed. Jira's calls to the old link are refused; the 15-minute sync carries on." };
  });
}

// --- Microsoft 365 ---

export async function createWorkspaceAction(projectId: string): Promise<ActionResult> {
  return guarded(projectId, async (user) => {
    const r = await createProjectWorkspace(projectId, user, "manual");
    return { ok: r.status !== "FAILED", message: r.message };
  });
}

export async function saveMeetingSettings(projectId: string, input: { enabled: boolean; mailbox: string; tag: string }): Promise<ActionResult> {
  return guarded(projectId, async (user) => {
    const mailbox = input.mailbox.trim().toLowerCase();
    if (mailbox && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mailbox)) return fail("The mailbox must be an email address, or blank for the project's PM.");
    const integration = await ensureIntegration(projectId, "MICROSOFT");
    const cfg = readMicrosoftConfig(integration.config);
    await prisma.projectIntegration.update({
      where: { id: integration.id },
      data: {
        enabled: input.enabled || !!cfg.teams,
        config: { ...(integration.config as Prisma.JsonObject), meetings: { enabled: input.enabled, mailbox, tag: input.tag.trim().slice(0, 100) } } as Prisma.InputJsonValue,
        updatedBy: user.name,
      },
    });
    await writeAudit({ actor: user, projectId, action: "update", entityType: "ProjectIntegration", entityId: integration.id, summary: `${input.enabled ? "Switched on" : "Switched off"} meeting evidence from Outlook` });
    return { ok: true, message: input.enabled ? "Saved. Meetings are checked every hour; use Check now to run it straight away." : "Saved. Meeting evidence is off." };
  });
}

export async function syncMeetingsNowAction(projectId: string): Promise<ActionResult> {
  return guarded(projectId, async () => {
    const integration = await getIntegration(projectId, "MICROSOFT");
    if (!integration || !readMicrosoftConfig(integration.config).meetings.enabled) return fail("Switch meeting evidence on first.");
    const r = await syncProjectMeetings(integration, "manual");
    return { ok: r.status !== "FAILED", message: r.message };
  });
}

// --- Release pipeline ---

export async function newPipelineTokenAction(projectId: string): Promise<ActionResult> {
  return guarded(projectId, async (user) => {
    const integration = await ensureIntegration(projectId, "PIPELINE");
    const { token, hash } = newToken("pmp");
    await prisma.projectIntegration.update({
      where: { id: integration.id },
      data: { enabled: true, tokenHash: hash, config: { tokenHint: tokenHint(token), tokenCreatedAt: new Date().toISOString() }, updatedBy: user.name },
    });
    await writeAudit({ actor: user, projectId, action: "update", entityType: "ProjectIntegration", entityId: integration.id, summary: `Made a new pipeline token (${tokenHint(token)}); the old one stops working` });
    return { ok: true, message: "Save this token as a secret in the pipeline now: it isn't shown again.", secret: token };
  });
}

export async function revokePipelineTokenAction(projectId: string): Promise<ActionResult> {
  return guarded(projectId, async (user) => {
    const integration = await getIntegration(projectId, "PIPELINE");
    if (!integration?.tokenHash) return fail("There's no pipeline token to revoke.");
    await prisma.projectIntegration.update({ where: { id: integration.id }, data: { enabled: false, tokenHash: null, config: { tokenHint: null, tokenCreatedAt: null }, updatedBy: user.name } });
    await writeAudit({ actor: user, projectId, action: "update", entityType: "ProjectIntegration", entityId: integration.id, summary: "Revoked the pipeline token" });
    return { ok: true, message: "Revoked. The pipeline's calls are refused until you make a new token." };
  });
}

// --- Sync log ---

/** Runs a failed step again (outbound steps only: a pipeline call is re-run from the pipeline). */
export async function retrySyncAction(projectId: string, logId: string): Promise<ActionResult> {
  return guarded(projectId, async (user) => {
    const log = await prisma.integrationSyncLog.findFirst({ where: { id: logId, projectId }, include: { integration: true } });
    if (!log) return fail("That log line is gone.");
    const i = log.integration;
    let r;
    if (i.kind === "JIRA" && (log.action === "sync" || log.action === "webhook")) r = await syncJiraProject(i, "retry");
    else if (i.kind === "JIRA" && log.action === "test") r = await recordSync(i, "test", "retry", () => testJiraConnection(i));
    else if (i.kind === "MICROSOFT" && log.action === "workspace") r = await createProjectWorkspace(projectId, user, "retry");
    else if (i.kind === "MICROSOFT" && log.action === "meetings") r = await syncProjectMeetings(i, "retry");
    else return fail("Pipeline calls can't be re-run from here: re-run the pipeline step.");
    return { ok: r.status !== "FAILED", message: r.message };
  });
}
