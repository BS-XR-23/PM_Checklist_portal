"use server";

// My Work quick actions. Done and reschedule go through each item's own
// update action, so the same access checks and audit lines apply as on the
// item's own page. Snoozing only hides the reminder for the person snoozing.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { toDateInputValue } from "@/lib/format";
import { canMarkDone, canReschedule, validateSnoozeUntil, type ReminderSource } from "@/lib/my-work";
import { updateChecklistItem } from "@/app/projects/[projectId]/checklist-actions";
import { updateActionItem } from "@/app/projects/[projectId]/action-items/action-item-actions";
import { updateDependency } from "@/app/projects/[projectId]/dependencies/dependency-actions";
import { updatePresalesActionItem } from "@/app/presales/[id]/action-item-actions";
import { updatePresalesProject } from "@/app/presales/actions";

const SOURCES: ReminderSource[] = ["CHECKLIST", "ACTION_ITEM", "DEPENDENCY", "PRESALES_OPPORTUNITY", "PRESALES_ACTION_ITEM", "PRESALES_STALE"];

function checkSource(source: string): ReminderSource {
  if (!SOURCES.includes(source as ReminderSource)) throw new Error("Unknown reminder type.");
  return source as ReminderSource;
}

function dateOnly(value: string): string {
  const d = new Date(`${value}T00:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(d.getTime())) throw new Error("Pick a date.");
  return value;
}

export async function markReminderDone(source: string, entityId: string) {
  const s = checkSource(source);
  if (!canMarkDone(s)) throw new Error("This one can't be marked done from My Work.");
  if (s === "ACTION_ITEM") {
    const a = await prisma.actionItem.findUniqueOrThrow({ where: { id: entityId }, select: { projectId: true } });
    await updateActionItem(entityId, a.projectId, { status: "Done" });
  } else if (s === "DEPENDENCY") {
    const d = await prisma.dependencyItem.findUniqueOrThrow({ where: { id: entityId }, select: { projectId: true } });
    await updateDependency(entityId, d.projectId, { status: "Done" });
  } else {
    const a = await prisma.presalesActionItem.findUniqueOrThrow({ where: { id: entityId }, select: { presalesProjectId: true } });
    await updatePresalesActionItem(entityId, a.presalesProjectId, { status: "Done" });
  }
  revalidatePath("/my-work");
}

export async function rescheduleReminder(source: string, entityId: string, date: string) {
  const s = checkSource(source);
  if (!canReschedule(s)) throw new Error("This one can only be snoozed.");
  const value = dateOnly(date);
  if (value < (toDateInputValue(new Date()) ?? "")) throw new Error("Pick today or a later day.");
  if (s === "CHECKLIST") {
    await updateChecklistItem(entityId, { plannedDate: value });
  } else if (s === "ACTION_ITEM") {
    const a = await prisma.actionItem.findUniqueOrThrow({ where: { id: entityId }, select: { projectId: true } });
    await updateActionItem(entityId, a.projectId, { dueDate: value });
  } else if (s === "DEPENDENCY") {
    const d = await prisma.dependencyItem.findUniqueOrThrow({ where: { id: entityId }, select: { projectId: true } });
    await updateDependency(entityId, d.projectId, { expectedDate: value });
  } else if (s === "PRESALES_ACTION_ITEM") {
    const a = await prisma.presalesActionItem.findUniqueOrThrow({ where: { id: entityId }, select: { presalesProjectId: true } });
    await updatePresalesActionItem(entityId, a.presalesProjectId, { dueDate: value });
  } else {
    await updatePresalesProject(entityId, { expectedCloseDate: value });
  }
  revalidatePath("/my-work");
}

export async function snoozeReminder(source: string, entityId: string, until: string) {
  const user = await requireUser();
  const s = checkSource(source);
  const day = validateSnoozeUntil(new Date(`${dateOnly(until)}T00:00:00`), new Date());
  await prisma.reminderSnooze.upsert({
    where: { userId_source_entityId: { userId: user.id, source: s, entityId } },
    create: { userId: user.id, source: s, entityId, until: day },
    update: { until: day },
  });
  revalidatePath("/my-work");
}

export async function unsnoozeReminder(source: string, entityId: string) {
  const user = await requireUser();
  await prisma.reminderSnooze.deleteMany({ where: { userId: user.id, source: checkSource(source), entityId } });
  revalidatePath("/my-work");
}
