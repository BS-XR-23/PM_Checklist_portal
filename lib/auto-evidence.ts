import "server-only";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/rbac";
import { appBaseUrl } from "@/lib/email";
import { getSystemActor } from "@/lib/system-actor";
import { SYSTEM_ACTOR_NAME } from "@/lib/constants";

// Auto-logged recurring evidence: when something in the portal is itself
// the evidence for an ongoing cadence item, log the occurrence for the PM
// instead of asking them to. Matched by the item's QMS reference, so a
// project whose checklist predates the reference is simply skipped.
export const CADENCE = {
  sprintPlanning: "Q19", // "Hold sprint planning meeting…" — logged when a sprint starts
  sprintReview: "Q25", // "Hold sprint review…" — logged when a sprint closes
  retro: "Q28", // "Hold the retrospective…" — logged when a retro is closed
  weeklyReport: "Q24", // "Upload the weekly status report…" — logged when a status report is generated
} as const;

export function projectUrl(projectId: string, path: string): string {
  return `${appBaseUrl()}/projects/${projectId}/${path}`;
}

/**
 * Logs one occurrence on the project's recurring item that answers `qmsRef`.
 * Skips quietly when there's no such item, or when the same evidence was
 * already logged for that date (a retried job, a double click).
 * Returns whether it logged.
 */
export async function logAutoOccurrence(input: {
  projectId: string;
  qmsRef: string;
  date: Date;
  link: string;
  notes: string;
  sprintId?: string | null;
  /** Leave a day alone that already has any log for this item (someone, or another source, logged it). */
  skipIfLoggedThatDay?: boolean;
}): Promise<boolean> {
  const item = await prisma.checklistItem.findFirst({
    where: { projectId: input.projectId, isRecurring: true, qmsRefs: { has: input.qmsRef } },
    orderBy: { order: "asc" },
    select: { id: true, itemText: true },
  });
  if (!item) return false;

  const day = new Date(input.date);
  day.setHours(0, 0, 0, 0);
  const duplicate = await prisma.checklistOccurrence.findFirst({
    where: { checklistItemId: item.id, date: day, ...(input.skipIfLoggedThatDay ? {} : { link: input.link }) },
    select: { id: true },
  });
  if (duplicate) return false;
  if (input.skipIfLoggedThatDay) {
    // The same evidence on another day (a meeting moved after it was logged).
    const sameLink = await prisma.checklistOccurrence.findFirst({ where: { checklistItemId: item.id, link: input.link }, select: { id: true } });
    if (sameLink) return false;
  }

  let sprintId = input.sprintId ?? null;
  if (sprintId === null) {
    const sprint = await prisma.sprint.findFirst({
      where: { projectId: input.projectId, startDate: { lte: day }, endDate: { gte: day } },
      orderBy: { startDate: "desc" },
      select: { id: true },
    });
    sprintId = sprint?.id ?? null;
  }

  const created = await prisma.checklistOccurrence.create({
    data: { checklistItemId: item.id, date: day, link: input.link, notes: input.notes, sprintId, recordedByName: SYSTEM_ACTOR_NAME },
  });
  const { _max } = await prisma.checklistOccurrence.aggregate({ where: { checklistItemId: item.id }, _max: { date: true } });
  await prisma.checklistItem.update({ where: { id: item.id }, data: { actualDate: _max.date } });

  await writeAudit({
    actor: await getSystemActor(),
    projectId: input.projectId,
    action: "create",
    entityType: "ChecklistOccurrence",
    entityId: created.id,
    summary: `Logged "${item.itemText.slice(0, 60)}" automatically: ${input.notes.slice(0, 120)}`,
  });

  try {
    revalidatePath(`/projects/${input.projectId}`, "layout");
  } catch {
    // Outside a request: nothing to revalidate.
  }
  return true;
}

/** Never lets evidence logging break the action that triggered it. */
export async function logAutoOccurrenceSafely(input: Parameters<typeof logAutoOccurrence>[0]): Promise<void> {
  try {
    await logAutoOccurrence(input);
  } catch (err) {
    console.error("[auto-evidence] could not log occurrence", input.qmsRef, err);
  }
}
