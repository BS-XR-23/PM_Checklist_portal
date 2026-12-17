"use server";

// Jira CSV re-import (Phase 3). Preview works out every change without saving;
// apply re-reads the same file and works it out again (never trusting the
// browser's copy of the plan), then saves through the same task operations
// as the rest of Delivery (lib/jira-apply.ts, shared with the live sync).

import { revalidatePath } from "next/cache";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { parseJiraExport, type ImportPlan, type JiraRow } from "@/lib/jira-import";
import type { NewSprint } from "@/lib/jira-new-sprint";
import { applyJiraPlan, createMissingSprints, planForProject } from "@/lib/jira-apply";

const MAX_BYTES = 10 * 1024 * 1024;

async function readExport(formData: FormData): Promise<{ rows: JiraRow[]; fileName: string }> {
  const file = formData.get("file");
  if (!file || typeof file !== "object" || !("arrayBuffer" in file)) throw new Error("Choose the Jira CSV export.");
  const f = file as File;
  if (f.size > MAX_BYTES) throw new Error("That file is over 10 MB.");
  return { rows: parseJiraExport(await f.arrayBuffer()), fileName: f.name };
}

/** `withSprints`: missing sprints the person has ticked, so the preview shows what would move into them. */
export async function previewJiraImport(projectId: string, formData: FormData, options: { titles: boolean; withSprints: string[] }): Promise<ImportPlan> {
  await requireModuleWrite(projectId, "DELIVERY");
  return planForProject(projectId, (await readExport(formData)).rows, options);
}

export async function applyJiraImport(
  projectId: string,
  formData: FormData,
  options: { createNew: boolean; titles: boolean; newSprints: NewSprint[] }
): Promise<{ updated: number; created: number; sprints: number; failed: string[] }> {
  const user = await requireModuleWrite(projectId, "DELIVERY");
  const { rows, fileName } = await readExport(formData);
  const via = ` (Jira import ${fileName.slice(0, 60)})`;
  const titles = options.titles;

  let plan = await planForProject(projectId, rows, { titles });
  const sprints = await createMissingSprints(user, projectId, plan, options.newSprints, via);
  if (sprints) plan = await planForProject(projectId, rows, { titles });
  const result = await applyJiraPlan(user, projectId, plan, { createNew: options.createNew, via });

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "WbsTask",
    summary: `Imported ${fileName} from Jira: ${result.updated} task(s) updated${result.created ? `, ${result.created} added` : ""}${sprints ? `, ${sprints} sprint(s) added` : ""}${result.failed.length ? `, ${result.failed.length} failed` : ""}`,
  });
  revalidatePath(`/projects/${projectId}/delivery`, "layout");
  return { ...result, sprints };
}
