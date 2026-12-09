import "server-only";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { writeAudit, type CurrentUser } from "@/lib/rbac";
import { channelNameFor, folderNameFor, readMicrosoftConfig } from "@/lib/integrations/core";
import { GraphError, graph, microsoftSettings } from "@/lib/integrations/msgraph";
import { ensureIntegration, recordSync, type SyncOutcome } from "@/lib/integrations/store";
import type { AutoSnapshot } from "@/lib/checklist-rules-core";

// Teams and SharePoint set-up (Phase 4): creates the project's Teams channel
// and SharePoint folder, then completes "Create MS Teams channel and
// SharePoint space" (QMS Q1) with the channel as evidence, and puts the folder
// on the repository item (Q2) as its link. Running it again reuses what's
// there (same names), so a retry never makes a second channel.

export const WORKSPACE_RULE = "ms-workspace";

type Channel = { id: string; displayName: string; webUrl: string };
type DriveItem = { id: string; webUrl: string };

const odataQuote = (s: string) => s.replace(/'/g, "''");
const encodePath = (p: string) => p.split("/").filter(Boolean).map(encodeURIComponent).join("/");

async function ensureChannel(teamId: string, name: string, description: string): Promise<{ channel: Channel; existed: boolean }> {
  try {
    const channel = await graph<Channel>(`/teams/${encodeURIComponent(teamId)}/channels`, { method: "POST", body: { displayName: name, description, membershipType: "standard" } });
    return { channel, existed: false };
  } catch (err) {
    if (!(err instanceof GraphError) || !(err.status === 409 || err.code === "NameAlreadyExists" || (err.status === 400 && /already exist/i.test(err.message)))) throw err;
    const found = await graph<{ value: Channel[] }>(`/teams/${encodeURIComponent(teamId)}/channels?$filter=${encodeURIComponent(`displayName eq '${odataQuote(name)}'`)}`);
    if (!found.value?.[0]) throw err;
    return { channel: found.value[0], existed: true };
  }
}

async function ensureSiteFolder(siteId: string, parent: string, name: string): Promise<DriveItem> {
  const site = encodeURIComponent(siteId);
  const parentPath = parent ? `/sites/${site}/drive/root:/${encodePath(parent)}:/children` : `/sites/${site}/drive/root/children`;
  try {
    return await graph<DriveItem>(parentPath, { method: "POST", body: { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" } });
  } catch (err) {
    if (!(err instanceof GraphError) || !(err.status === 409 || err.code === "nameAlreadyExists")) throw err;
    return graph<DriveItem>(`/sites/${site}/drive/root:/${encodePath([parent, name].filter(Boolean).join("/"))}`);
  }
}

/** The channel's own Files folder. Teams makes it a little after the channel, so it may not be there yet. */
async function channelFolder(teamId: string, channelId: string): Promise<DriveItem | null> {
  try {
    return await graph<DriveItem>(`/teams/${encodeURIComponent(teamId)}/channels/${encodeURIComponent(channelId)}/filesFolder`);
  } catch (err) {
    if (err instanceof GraphError && (err.status === 404 || err.status === 400 || err.status >= 500)) return null;
    throw err;
  }
}

async function fileOnChecklist(projectId: string, actor: CurrentUser, channelUrl: string, folderUrl: string | null): Promise<string[]> {
  const done: string[] = [];
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const q1 = await prisma.checklistItem.findFirst({ where: { projectId, type: "PM", isRecurring: false, qmsRefs: { has: "Q1" } }, orderBy: { order: "asc" } });
  if (q1 && !q1.autoOptOut && q1.status !== "COMPLETED" && q1.status !== "NOT_APPLICABLE") {
    const snapshot: AutoSnapshot = { status: q1.status, actualDate: q1.actualDate?.toISOString() ?? null, link: q1.link, notes: q1.notes };
    const updated = await prisma.checklistItem.updateMany({
      where: { id: q1.id, status: q1.status, autoOptOut: false },
      data: {
        status: "COMPLETED",
        actualDate: today,
        link: channelUrl,
        notes: q1.notes?.trim() ? q1.notes : `Teams channel created from the portal${folderUrl ? `; SharePoint folder: ${folderUrl}` : ""}.`,
        autoRule: WORKSPACE_RULE,
        autoSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
    if (updated.count) {
      done.push("completed the Teams/SharePoint checklist item");
      await writeAudit({ actor, projectId, action: "update", entityType: "ChecklistItem", entityId: q1.id, summary: `Completed "${q1.itemText.slice(0, 60)}" with the new Teams channel`, diff: { before: snapshot, rule: WORKSPACE_RULE } });
    }
  }
  if (folderUrl) {
    const q2 = await prisma.checklistItem.findFirst({ where: { projectId, type: "PM", isRecurring: false, qmsRefs: { has: "Q2" } }, orderBy: { order: "asc" } });
    if (q2 && !q2.link) {
      await prisma.checklistItem.update({ where: { id: q2.id }, data: { link: folderUrl } });
      done.push("linked the folder on the project repository item");
      await writeAudit({ actor, projectId, action: "update", entityType: "ChecklistItem", entityId: q2.id, summary: `Linked the SharePoint folder on "${q2.itemText.slice(0, 60)}"` });
    }
  }
  return done;
}

/** Creates (or finds) the channel and folder for a project and records them. */
export async function createProjectWorkspace(projectId: string, actor: CurrentUser, trigger: "manual" | "retry" | "project-created"): Promise<SyncOutcome> {
  const integration = await ensureIntegration(projectId, "MICROSOFT");
  return recordSync(integration, "workspace", trigger, async () => {
    const s = microsoftSettings();
    if (!s) return { status: "FAILED", message: "Microsoft 365 isn't set up for the portal yet (ask IT for the app registration)." };
    if (!s.teamId) return { status: "FAILED", message: "No team is set for project channels (MS_TEAMS_TEAM_ID). Ask IT which team to use." };
    const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true, client: true } });
    const current = readMicrosoftConfig(integration.config);

    const { channel, existed } = await ensureChannel(s.teamId, channelNameFor(project.name), `PM Portal project: ${project.name}${project.client ? ` (${project.client})` : ""}`.slice(0, 1024));
    let folderUrl: string | null = null;
    const notes: string[] = [];
    if (s.siteId) folderUrl = (await ensureSiteFolder(s.siteId, s.folder, folderNameFor(project.name))).webUrl;
    else {
      folderUrl = (await channelFolder(s.teamId, channel.id))?.webUrl ?? null;
      if (!folderUrl) notes.push("Teams is still making the channel's Files folder; run this again in a few minutes to link it");
    }

    const fresh = await prisma.projectIntegration.findUniqueOrThrow({ where: { id: integration.id }, select: { config: true } });
    await prisma.projectIntegration.update({
      where: { id: integration.id },
      data: {
        enabled: true,
        updatedBy: actor.name,
        config: {
          ...(fresh.config as Prisma.JsonObject),
          teams: { channelId: channel.id, channelUrl: channel.webUrl, folderUrl, createdAt: current.teams?.createdAt || new Date().toISOString() },
        } as Prisma.InputJsonValue,
      },
    });
    await writeAudit({
      actor,
      projectId,
      action: existed ? "update" : "create",
      entityType: "ProjectIntegration",
      entityId: integration.id,
      summary: `${existed ? "Linked the existing" : "Created the"} Teams channel "${channel.displayName}"${folderUrl ? " and SharePoint folder" : ""}`,
    });
    const filed = await fileOnChecklist(projectId, actor, channel.webUrl, folderUrl);
    try {
      revalidatePath(`/projects/${projectId}`, "layout");
    } catch {
      // Outside a request.
    }
    return {
      status: notes.length ? "PARTIAL" : "SUCCESS",
      message: [`${existed ? "Found" : "Created"} the Teams channel "${channel.displayName}"${folderUrl ? " and the SharePoint folder" : ""}.`, ...filed.map((f) => `Also ${f}.`), ...notes.map((n) => `${n}.`)].join(" "),
      changes: 1 + (folderUrl ? 1 : 0) + filed.length,
    };
  });
}
