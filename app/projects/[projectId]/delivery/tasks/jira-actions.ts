"use server";

// Jira CSV import (Phase 3). Preview works out every change without saving;
// apply re-reads the same file and works it out again (never trusting the
// browser's copy of the plan), then saves through the same task operations
// as the rest of Delivery (lib/jira-apply.ts, shared with the live sync).

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isProjectPm, requireModuleWrite, writeAudit, type CurrentUser } from "@/lib/rbac";
import { parseJiraExport, type ImportPlan, type JiraRow } from "@/lib/jira-import";
import type { NewSprint } from "@/lib/jira-new-sprint";
import { applyJiraPlan, checkNewSprints, createMissingSprints, findMissingPeople, planForProject, type MissingPerson } from "@/lib/jira-apply";
import { readJiraConfig, readStatuses } from "@/lib/integrations/core";
import { ensureIntegration, getIntegration } from "@/lib/integrations/store";
import { listProjectRoles } from "@/lib/staffing";
import { addStaffingRow } from "../../resourcing/resourcing-actions";
import { UserError } from "@/lib/user-error";

const MAX_BYTES = 10 * 1024 * 1024;

async function readExport(formData: FormData): Promise<{ rows: JiraRow[]; fileName: string }> {
  const file = formData.get("file");
  if (!file || typeof file !== "object" || !("arrayBuffer" in file)) throw new UserError("Choose the Jira CSV export.");
  const f = file as File;
  if (f.size > MAX_BYTES) throw new UserError("That file is over 10 MB.");
  return { rows: parseJiraExport(await f.arrayBuffer()), fileName: f.name };
}

/** Choices that decide what the import changes; the same for the preview and for saving. */
type Choices = {
  titles: boolean;
  createNew: boolean;
  epics: boolean;
  /** In-progress statuses to count as complete. Left out: the project's saved ones. */
  doneStatuses?: string[];
};

export type JiraPreview = {
  plan: ImportPlan;
  people: MissingPerson[];
  roles: { id: string; name: string }[];
  /** The in-progress statuses this preview counted as complete, including saved ones the file doesn't mention. */
  doneStatuses: string[];
  /** Only the project's PM or a Super Admin adds people to the team or changes which statuses count as complete. */
  canManage: boolean;
};

const savedStatuses = async (projectId: string) => readJiraConfig((await getIntegration(projectId, "JIRA"))?.config).doneStatuses;

/** `withSprints` and `withPeople`: what the person has ticked, so the preview shows what would move or be assigned. */
export async function previewJiraImport(projectId: string, formData: FormData, options: Choices & { withSprints: string[]; withPeople: string[] }): Promise<JiraPreview> {
  const user = await requireModuleWrite(projectId, "DELIVERY");
  const canManage = await isProjectPm(user, projectId);
  const { rows } = await readExport(formData);
  const doneStatuses = canManage && options.doneStatuses ? readStatuses(options.doneStatuses) : await savedStatuses(projectId);
  const plan = await planForProject(projectId, rows, {
    titles: options.titles,
    addNew: options.createNew,
    addEpics: options.epics,
    doneStatuses,
    withSprints: options.withSprints,
    withPeople: canManage ? options.withPeople : [],
  });
  if (!canManage) return { plan, people: plan.missingPeople.map((p) => ({ ...p, person: null, ambiguous: false })), roles: [], doneStatuses, canManage };
  const people = await findMissingPeople(plan);
  const roles = people.some((p) => p.person) ? (await listProjectRoles()).map((r) => ({ id: r.id, name: r.name })) : [];
  return { plan, people, roles, doneStatuses, canManage };
}

const sameList = (a: string[], b: string[]) => a.map((s) => s.toLowerCase()).sort().join("\n") === b.map((s) => s.toLowerCase()).sort().join("\n");

/** Keeps the choice with the project's Jira settings, so the next import and the live sync count the same way. */
async function saveDoneStatuses(user: CurrentUser, projectId: string, doneStatuses: string[]) {
  const row = await ensureIntegration(projectId, "JIRA");
  await prisma.projectIntegration.update({
    where: { id: row.id },
    data: { config: { ...((row.config ?? {}) as Prisma.JsonObject), doneStatuses }, updatedBy: user.name },
  });
  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "ProjectIntegration",
    entityId: row.id,
    summary: doneStatuses.length ? `Jira statuses that count as complete: ${doneStatuses.join(", ")}` : "Only Jira's own done statuses count as complete",
  });
}

export async function applyJiraImport(
  projectId: string,
  formData: FormData,
  options: Choices & { newSprints: NewSprint[]; newPeople: { personId: string; roleId: string }[] }
): Promise<{ updated: number; created: number; sprints: number; people: number; failed: string[] }> {
  const user = await requireModuleWrite(projectId, "DELIVERY");
  const canManage = await isProjectPm(user, projectId);
  const { rows, fileName } = await readExport(formData);
  const via = ` (Jira import ${fileName.slice(0, 60)})`;

  const saved = await savedStatuses(projectId);
  const doneStatuses = options.doneStatuses ? readStatuses(options.doneStatuses) : saved;
  const statusesChange = !sameList(doneStatuses, saved);
  if (!canManage && (statusesChange || options.newPeople.length)) throw new UserError("Only the project's PM or a Super Admin can add people to the team or change which statuses count as complete.");
  const planOptions = { titles: options.titles, addNew: options.createNew, addEpics: options.epics, doneStatuses };

  // Everything is checked before the first change is saved.
  let plan = await planForProject(projectId, rows, planOptions);
  checkNewSprints(plan, options.newSprints);
  const joining: { personId: string; roleId: string }[] = [];
  if (options.newPeople.length) {
    const roleIds = new Set((await listProjectRoles()).map((r) => r.id));
    for (const m of await findMissingPeople(plan)) {
      const chosen = m.person && options.newPeople.find((p) => p.personId === m.person!.id);
      if (!chosen) continue;
      if (!roleIds.has(chosen.roleId)) throw new UserError(`Pick a role for ${m.name}.`);
      joining.push(chosen);
    }
  }

  const sprints = await createMissingSprints(user, projectId, plan, options.newSprints, via);
  for (const p of joining) await addStaffingRow(projectId, { ...p, startDate: null, endDate: null });
  if (statusesChange) await saveDoneStatuses(user, projectId, doneStatuses);
  if (sprints || joining.length) plan = await planForProject(projectId, rows, planOptions);
  const result = await applyJiraPlan(user, projectId, plan, { via });

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "WbsTask",
    summary: `Imported ${fileName} from Jira: ${result.updated} task(s) updated${result.created ? `, ${result.created} added` : ""}${sprints ? `, ${sprints} sprint(s) added` : ""}${joining.length ? `, ${joining.length} added to the team` : ""}${result.failed.length ? `, ${result.failed.length} failed` : ""}`,
  });
  revalidatePath(`/projects/${projectId}/delivery`, "layout");
  revalidatePath(`/projects/${projectId}/dashboard`);
  return { ...result, sprints, people: joining.length };
}
