"use server";

// Bulk edit (Phase 3): set one or more fields on many rows at once. Each row
// goes through that register's own update action, so access checks, side
// effects (dates on completion, sprint snapshots) and audit lines are the
// same as editing the rows one by one.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { updateChecklistItem } from "./checklist-actions";
import { updateRisk } from "./risks/risk-actions";
import { updateUatCase } from "./delivery/uat/uat-actions";
import { assignTaskToSprint, updateTaskProgress, updateWbsTask } from "./delivery/delivery-actions";
import { ITEM_STATUSES, RISK_STATUSES, UAT_CASE_STATUSES, type ItemStatus } from "@/lib/constants";

export type BulkResult = { updated: number; failed: string[] };
const MAX = 500;

async function each(ids: string[], label: (id: string) => Promise<string>, fn: (id: string) => Promise<void>): Promise<BulkResult> {
  const unique = Array.from(new Set(ids));
  if (unique.length === 0) throw new Error("Select some rows first.");
  if (unique.length > MAX) throw new Error(`Edit up to ${MAX} rows at a time.`);
  let updated = 0;
  const failed: string[] = [];
  for (const id of unique) {
    try {
      await fn(id);
      updated++;
    } catch (err) {
      failed.push(`${await label(id).catch(() => id)}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { updated, failed };
}

function oneOf<T extends string>(value: string | undefined, list: readonly T[], what: string): T | undefined {
  if (value === undefined) return undefined;
  if (!list.includes(value as T)) throw new Error(`Unknown ${what} "${value}".`);
  return value as T;
}

export async function bulkUpdateChecklistItems(ids: string[], patch: { status?: string; ownerPersonId?: string | null; plannedDate?: string | null }): Promise<BulkResult> {
  const status = oneOf(patch.status, ITEM_STATUSES, "status") as ItemStatus | undefined;
  const data = {
    ...(status ? { status } : {}),
    ...(patch.ownerPersonId !== undefined ? { ownerPersonId: patch.ownerPersonId } : {}),
    ...(patch.plannedDate !== undefined ? { plannedDate: patch.plannedDate } : {}),
  };
  if (Object.keys(data).length === 0) throw new Error("Choose what to change.");
  const label = async (id: string) => (await prisma.checklistItem.findUnique({ where: { id }, select: { itemText: true } }))?.itemText.slice(0, 50) ?? id;
  return each(ids, label, (id) => updateChecklistItem(id, data));
}

export async function bulkUpdateRisks(projectId: string, ids: string[], patch: { status?: string; ownerPersonId?: string | null }): Promise<BulkResult> {
  const status = oneOf(patch.status, RISK_STATUSES, "status");
  const data = { ...(status ? { status } : {}), ...(patch.ownerPersonId !== undefined ? { ownerPersonId: patch.ownerPersonId } : {}) };
  if (Object.keys(data).length === 0) throw new Error("Choose what to change.");
  const label = async (id: string) => (await prisma.riskItem.findUnique({ where: { id }, select: { description: true } }))?.description.slice(0, 50) ?? id;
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
  if (Object.keys(data).length === 0) throw new Error("Choose what to change.");
  const label = async (id: string) => (await prisma.uatCase.findUnique({ where: { id }, select: { title: true } }))?.title.slice(0, 50) ?? id;
  const r = await each(ids, label, (id) => updateUatCase(id, projectId, data));
  revalidatePath(`/projects/${projectId}/delivery/uat`);
  return r;
}

/** Tasks: move to a sprint (or the backlog) and/or set the assignee. */
export async function bulkUpdateTasks(projectId: string, ids: string[], patch: { sprintId?: string | null; personId?: string | null }): Promise<BulkResult> {
  if (patch.sprintId === undefined && patch.personId === undefined) throw new Error("Choose what to change.");
  const label = async (id: string) => {
    const t = await prisma.wbsTask.findUnique({ where: { id }, select: { wbsNumber: true, title: true } });
    return t ? `${t.wbsNumber} ${t.title}`.trim().slice(0, 50) : id;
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
