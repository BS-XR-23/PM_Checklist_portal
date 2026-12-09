"use server";

// Jira CSV re-import (Phase 3). Preview works out every change without saving;
// apply re-reads the same file and works it out again (never trusting the
// browser's copy of the plan), then saves through the same task operations
// as the rest of Delivery (lib/jira-apply.ts, shared with the live sync).

import { revalidatePath } from "next/cache";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { parseJiraExport, type ImportPlan } from "@/lib/jira-import";
import { applyJiraPlan, planForProject } from "@/lib/jira-apply";

const MAX_BYTES = 10 * 1024 * 1024;

async function planFor(projectId: string, formData: FormData): Promise<{ plan: ImportPlan; fileName: string }> {
  const file = formData.get("file");
  if (!file || typeof file !== "object" || !("arrayBuffer" in file)) throw new Error("Choose the Jira CSV export.");
  const f = file as File;
  if (f.size > MAX_BYTES) throw new Error("That file is over 10 MB.");
  const rows = parseJiraExport(await f.arrayBuffer());
  return { plan: await planForProject(projectId, rows), fileName: f.name };
}

export async function previewJiraImport(projectId: string, formData: FormData): Promise<ImportPlan> {
  await requireModuleWrite(projectId, "DELIVERY");
  return (await planFor(projectId, formData)).plan;
}

export async function applyJiraImport(projectId: string, formData: FormData, options: { createNew: boolean }): Promise<{ updated: number; created: number; failed: string[] }> {
  const user = await requireModuleWrite(projectId, "DELIVERY");
  const { plan, fileName } = await planFor(projectId, formData);
  const result = await applyJiraPlan(user, projectId, plan, { createNew: options.createNew, via: ` (Jira import ${fileName.slice(0, 60)})` });

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "WbsTask",
    summary: `Imported ${fileName} from Jira: ${result.updated} task(s) updated${result.created ? `, ${result.created} added` : ""}${result.failed.length ? `, ${result.failed.length} failed` : ""}`,
  });
  revalidatePath(`/projects/${projectId}/delivery`, "layout");
  return result;
}
