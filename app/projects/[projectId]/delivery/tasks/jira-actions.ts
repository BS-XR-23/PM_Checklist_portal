"use server";

// Jira CSV re-import (Phase 3). Preview works out every change without saving;
// apply re-reads the same file and works it out again (never trusting the
// browser's copy of the plan), then saves through the regular task actions,
// so the same checks, audit lines and sprint snapshots apply.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { parseJiraExport, planJiraImport, type ImportPlan } from "@/lib/jira-import";
import { assignTaskToSprint, updateTaskProgress, updateWbsTask } from "../delivery-actions";

const MAX_BYTES = 10 * 1024 * 1024;

async function planFor(projectId: string, formData: FormData): Promise<{ plan: ImportPlan; fileName: string; summaries: Map<string, string> }> {
  const file = formData.get("file");
  if (!file || typeof file !== "object" || !("arrayBuffer" in file)) throw new Error("Choose the Jira CSV export.");
  const f = file as File;
  if (f.size > MAX_BYTES) throw new Error("That file is over 10 MB.");
  const rows = parseJiraExport(await f.arrayBuffer());
  const [tasks, sprints, engagements] = await Promise.all([
    prisma.wbsTask.findMany({ where: { projectId }, select: { id: true, wbsNumber: true, title: true, storyPoints: true, pctComplete: true, actualHours: true, sprintId: true, personId: true } }),
    prisma.sprint.findMany({ where: { projectId }, select: { id: true, name: true, closedAt: true } }),
    prisma.projectEngagement.findMany({ where: { projectId }, select: { person: { select: { id: true, name: true } } } }),
  ]);
  const people = Array.from(new Map(engagements.map((e) => [e.person.id, e.person])).values());
  const plan = planJiraImport(rows, tasks, sprints.map((s) => ({ id: s.id, name: s.name, closed: !!s.closedAt })), people);
  return { plan, fileName: f.name, summaries: new Map(rows.map((r) => [r.key, r.summary])) };
}

export async function previewJiraImport(projectId: string, formData: FormData): Promise<ImportPlan> {
  await requireModuleWrite(projectId, "DELIVERY");
  return (await planFor(projectId, formData)).plan;
}

export async function applyJiraImport(projectId: string, formData: FormData, options: { createNew: boolean }): Promise<{ updated: number; created: number; failed: string[] }> {
  const user = await requireModuleWrite(projectId, "DELIVERY");
  const { plan, fileName } = await planFor(projectId, formData);
  let updated = 0;
  const failed: string[] = [];

  for (const u of plan.updates) {
    const s = u.set;
    if (Object.keys(s).length === 0) continue;
    try {
      // Sprint first: progress is tracked against the sprint the task lands in.
      if (s.sprintId) await assignTaskToSprint(u.taskId, s.sprintId, projectId);
      if (s.storyPoints !== undefined) await updateWbsTask(u.taskId, projectId, { storyPoints: s.storyPoints });
      const inSprint = !!s.sprintId || !!(await prisma.wbsTask.findUnique({ where: { id: u.taskId }, select: { sprintId: true } }))?.sprintId;
      if (s.pctComplete !== undefined || s.actualHours !== undefined || (s.personId && inSprint)) {
        await updateTaskProgress(u.taskId, projectId, {
          ...(s.pctComplete !== undefined ? { pctComplete: s.pctComplete } : {}),
          ...(s.actualHours !== undefined ? { actualHours: s.actualHours } : {}),
          ...(s.personId ? { personId: s.personId } : {}),
        });
      } else if (s.personId) {
        await updateWbsTask(u.taskId, projectId, { personId: s.personId });
      }
      updated++;
    } catch (err) {
      failed.push(`${u.key}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let created = 0;
  if (options.createNew && plan.newIssues.length) {
    await prisma.wbsTask.createMany({
      data: plan.newIssues.map((i) => ({ projectId, wbsNumber: i.key, title: i.summary || i.key, storyPoints: i.storyPoints ?? 0 })),
    });
    created = plan.newIssues.length;
  }

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "WbsTask",
    summary: `Imported ${fileName} from Jira: ${updated} task(s) updated${created ? `, ${created} added` : ""}${failed.length ? `, ${failed.length} failed` : ""}`,
  });
  revalidatePath(`/projects/${projectId}/delivery`, "layout");
  return { updated, created, failed };
}
