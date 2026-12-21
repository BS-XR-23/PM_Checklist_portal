"use server";

// Bulk edit (Phase 3): set one or more fields on many rows at once. Each row
// goes through that register's own update action, so access checks, side
// effects (dates on completion, sprint snapshots) and audit lines are the
// same as editing the rows one by one.

import { revalidatePath } from "next/cache";
import type { ModuleName } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, meetsLevel } from "@/lib/rbac";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { updateChecklistItem } from "./checklist-actions";
import { updateRisk } from "./risks/risk-actions";
import { updateUatCase } from "./delivery/uat/uat-actions";
import { assignTaskToSprint, updateTaskProgress, updateWbsTask } from "./delivery/delivery-actions";
import { ITEM_STATUSES, RISK_STATUSES, UAT_CASE_STATUSES, type ItemStatus } from "@/lib/constants";
import { UserError } from "@/lib/user-error";

export type BulkResult = { updated: number; failed: string[] };
const MAX = 500;

async function each(ids: string[], label: (id: string) => Promise<string>, fn: (id: string) => Promise<void>): Promise<BulkResult> {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) throw new UserError("Select some rows first.");
  if (unique.length > MAX) throw new UserError(`Edit up to ${MAX} rows at a time.`);
  let updated = 0;
  const failed: string[] = [];
  for (const id of unique) {
    try {
      await fn(id);
      updated++;
    } catch (err) {
      failed.push(`${await label(id).catch(() => "A row you can't see")}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { updated, failed };
}

/**
 * A row's name for the "couldn't change" list — only if the person can see
 * it. A row they can't see (another project, or a module they have no access
 * to) is never named, so a failed bulk edit can't be used to read titles.
 */
async function visibleName(row: { projectId: string; name: string } | null, module: ModuleName | null): Promise<string> {
  if (!row || !module) return "A row you can't see";
  return meetsLevel(await getModuleAccess(row.projectId, module), "READ_LIMITED") ? row.name.slice(0, 50) : "A row you can't see";
}

function oneOf<T extends string>(value: string | undefined, list: readonly T[], what: string): T | undefined {
  if (value === undefined) return undefined;
  if (!list.includes(value as T)) throw new UserError(`Unknown ${what} "${value}".`);
  return value as T;
}

export async function bulkUpdateChecklistItems(ids: string[], patch: { status?: string; ownerPersonId?: string | null; plannedDate?: string | null }): Promise<BulkResult> {
  const status = oneOf(patch.status, ITEM_STATUSES, "status") as ItemStatus | undefined;
  const data = {
    ...(status ? { status } : {}),
    ...(patch.ownerPersonId !== undefined ? { ownerPersonId: patch.ownerPersonId } : {}),
    ...(patch.plannedDate !== undefined ? { plannedDate: patch.plannedDate } : {}),
  };
  if (Object.keys(data).length === 0) throw new UserError("Choose what to change.");
  const label = async (id: string) => {
    const r = await prisma.checklistItem.findUnique({ where: { id }, select: { projectId: true, itemText: true, type: true } });
    return visibleName(r && { projectId: r.projectId, name: r.itemText }, r ? CHECKLIST_TYPE_BY_KEY[r.type as ChecklistType]?.moduleName ?? null : null);
  };
  return each(ids, label, (id) => updateChecklistItem(id, data));
}

export async function bulkUpdateRisks(projectId: string, ids: string[], patch: { status?: string; ownerPersonId?: string | null }): Promise<BulkResult> {
  const status = oneOf(patch.status, RISK_STATUSES, "status");
  const data = { ...(status ? { status } : {}), ...(patch.ownerPersonId !== undefined ? { ownerPersonId: patch.ownerPersonId } : {}) };
  if (Object.keys(data).length === 0) throw new UserError("Choose what to change.");
  const label = async (id: string) => {
    const r = await prisma.riskItem.findUnique({ where: { id }, select: { projectId: true, description: true } });
    return visibleName(r && { projectId: r.projectId, name: r.description }, "RISK_REGISTER");
  };
  const r = await each(ids, label, (id) => updateRisk(id, projectId, data));
  revalidatePath(`/projects/${projectId}/risks`);
  return r;
}

export async function bulkUpdateUatCases(projectId: string, ids: string[], patch: { status?: string; ownerPersonId?: string | null; executedDate?: string | null }): Promise<BulkResult> {
  const status = oneOf(patch.status, UAT_CASE_STATUSES, "status");
  const data = {
    ...(status ? { status } : {}),
    ...(patch.ownerPersonId !== undefined ? { ownerPersonId: patch.ownerPersonId } : {}),
    ...(patch.executedDate !== undefined ? { executedDate: patch.executedDate } : {}),
  };
  if (Object.keys(data).length === 0) throw new UserError("Choose what to change.");
  const label = async (id: string) => {
    const r = await prisma.uatCase.findUnique({ where: { id }, select: { projectId: true, title: true } });
    return visibleName(r && { projectId: r.projectId, name: r.title }, "UAT");
  };
  const r = await each(ids, label, (id) => updateUatCase(id, projectId, data));
  revalidatePath(`/projects/${projectId}/delivery/uat`);
  return r;
}

/** Tasks: move to a sprint (or the backlog) and/or set the assignee. */
export async function bulkUpdateTasks(projectId: string, ids: string[], patch: { sprintId?: string | null; personId?: string | null }): Promise<BulkResult> {
  if (patch.sprintId === undefined && patch.personId === undefined) throw new UserError("Choose what to change.");
  const label = async (id: string) => {
    const t = await prisma.wbsTask.findUnique({ where: { id }, select: { projectId: true, wbsNumber: true, title: true } });
    return visibleName(t && { projectId: t.projectId, name: `${t.wbsNumber} ${t.title}`.trim() }, "DELIVERY");
  };
  return each(ids, label, async (id) => {
    if (patch.sprintId !== undefined) await assignTaskToSprint(id, patch.sprintId, projectId);
    if (patch.personId !== undefined) {
      const task = await prisma.wbsTask.findUniqueOrThrow({ where: { id }, select: { sprint: { select: { closedAt: true } } } });
      // In an open sprint the assignee also sets the competency multiplier.
      if (task.sprint && !task.sprint.closedAt) await updateTaskProgress(id, projectId, { personId: patch.personId });
      else await updateWbsTask(id, projectId, { personId: patch.personId });
    }
  });
}
