"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { parseDateInput } from "@/lib/format";
import { requireModuleWrite, performTpmOverride, writeAudit } from "@/lib/rbac";
import { ITEM_STATUSES, type ItemStatus } from "@/lib/constants";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { checklistActualDateForStatus, normalizeLink } from "@/lib/checklist";
import { Prisma, type ChecklistItem } from "@prisma/client";
import { isAutoSnapshot } from "@/lib/checklist-rules-core";
import { removeEvidenceFile, saveEvidenceFile } from "@/lib/evidence-files";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

// Every action authorizes against the type stored on the item itself, never
// one the browser sends — otherwise edit rights on one checklist (say
// DevOps) would open up every other checklist on the same project.
function configFor(type: string) {
  const config = CHECKLIST_TYPE_BY_KEY[type as ChecklistType];
  if (!config) throw new UserError(`Unknown checklist type "${type}".`);
  return config;
}

function revalidateChecklist(projectId: string, checklistType: string) {
  const config = configFor(checklistType);
  revalidatePath(`/projects/${projectId}/checklist/${config.routeSegment}`);
  revalidatePath(`/projects/${projectId}/checklist/qms`);
  revalidatePath(`/projects/${projectId}/dashboard`);
  revalidatePath(`/projects/${projectId}/milestones`);
  revalidatePath(`/projects/${projectId}/activity`);
  revalidatePath("/projects");
  revalidatePath("/portfolio");
  revalidatePath("/my-work");
}

type ChecklistUpdateData = Partial<{
  itemText: string;
  ownerPersonId: string | null;
  plannedDate: string | null;
  actualDate: string | null;
  link: string;
  status: ItemStatus;
  notes: string;
  isRecurring: boolean;
}>;

function toPrismaData(existing: ChecklistItem, data: ChecklistUpdateData) {
  if (data.itemText !== undefined && !data.itemText.trim()) throw new UserError("The item needs some wording.");
  if (data.status !== undefined && !ITEM_STATUSES.includes(data.status)) throw new UserError(`Unknown status "${data.status}".`);

  let actualDate = data.actualDate !== undefined ? parseDateInput(data.actualDate) : undefined;
  // Completing stamps today when no actual date is set; reopening a
  // completed item clears the date it was done (lib/checklist.ts).
  if (data.status !== undefined && data.status !== existing.status) {
    const auto = checklistActualDateForStatus(existing.status, data.status, actualDate !== undefined ? actualDate : existing.actualDate, new Date(new Date().setHours(0, 0, 0, 0)));
    if (auto !== undefined) actualDate = auto;
  }

  return {
    ...(data.itemText !== undefined ? { itemText: data.itemText.trim() } : {}),
    ...(data.ownerPersonId !== undefined ? { ownerPersonId: data.ownerPersonId } : {}),
    ...(data.plannedDate !== undefined ? { plannedDate: parseDateInput(data.plannedDate) } : {}),
    ...(actualDate !== undefined ? { actualDate } : {}),
    ...(data.link !== undefined ? { link: normalizeLink(data.link) } : {}),
    ...(data.status !== undefined ? { status: data.status } : {}),
    ...(data.notes !== undefined ? { notes: data.notes.trim() || null } : {}),
    ...(data.isRecurring !== undefined ? { isRecurring: data.isRecurring } : {}),
    // Reopening an item a rule completed is the PM saying "not yet": the
    // badge goes and the rule never completes it again (lib/checklist-rules.ts).
    ...(existing.autoRule && data.status !== undefined && data.status !== "COMPLETED"
      ? { autoRule: null, autoSnapshot: Prisma.DbNull, autoOptOut: true }
      : {}),
  };
}

export async function updateChecklistItem(itemId: string, data: ChecklistUpdateData) {
  // Guessed-ID fix: look up the item's real project and type and authorize
  // against those.
  const existing = await prisma.checklistItem.findUniqueOrThrow({ where: { id: itemId } });
  const user = await requireModuleWrite(existing.projectId, configFor(existing.type).moduleName);

  // Renaming wording: a PM may only rename an item they added themselves;
  // renaming a fixed template item's text is Admin-only, enforced here (not
  // just hidden in the UI) so a crafted request can't bypass it.
  if (data.itemText !== undefined && !existing.isCustom && !can(user, "templates.reword")) {
    throw new UserError("Only a Super Admin can rename a fixed checklist item's wording.");
  }

  await prisma.checklistItem.update({ where: { id: itemId }, data: toPrismaData(existing, data) });

  await writeAudit({
    actor: user,
    projectId: existing.projectId,
    action: "update",
    entityType: "ChecklistItem",
    entityId: itemId,
    summary: `Updated checklist item "${existing.itemText.slice(0, 60)}"`,
    diff: { before: existing, changes: data },
  });

  revalidateChecklist(existing.projectId, existing.type);
}

export async function tpmOverrideChecklistItem(itemId: string, data: Omit<ChecklistUpdateData, "itemText" | "isRecurring">, reason: string) {
  const existing = await prisma.checklistItem.findUniqueOrThrow({ where: { id: itemId } });
  const prismaData = toPrismaData(existing, data);

  await performTpmOverride({
    projectId: existing.projectId,
    module: configFor(existing.type).moduleName,
    entityType: "ChecklistItem",
    entityId: itemId,
    reason,
    summary: `edited checklist item "${existing.itemText.slice(0, 60)}"`,
    diff: { before: existing, changes: data },
    mutate: () => prisma.checklistItem.update({ where: { id: itemId }, data: prismaData }),
  });

  revalidateChecklist(existing.projectId, existing.type);
}

/**
 * Undoes an automatic completion: puts back the status, date, link and notes
 * the item had before the rule ran, and opts the item out of that rule.
 */
export async function undoAutoComplete(itemId: string) {
  const existing = await prisma.checklistItem.findUniqueOrThrow({ where: { id: itemId } });
  const user = await requireModuleWrite(existing.projectId, configFor(existing.type).moduleName);
  if (!existing.autoRule) throw new UserError("This item wasn't completed automatically.");
  const before = isAutoSnapshot(existing.autoSnapshot) ? existing.autoSnapshot : { status: "NOT_STARTED", actualDate: null, link: null, notes: null };

  await prisma.checklistItem.update({
    where: { id: itemId },
    data: {
      status: before.status,
      actualDate: before.actualDate ? new Date(before.actualDate) : null,
      link: before.link,
      notes: before.notes,
      autoRule: null,
      autoSnapshot: Prisma.DbNull,
      autoOptOut: true,
    },
  });

  await writeAudit({
    actor: user,
    projectId: existing.projectId,
    action: "update",
    entityType: "ChecklistItem",
    entityId: itemId,
    summary: `Undid the automatic completion of "${existing.itemText.slice(0, 60)}"`,
    diff: { rule: existing.autoRule, restored: before },
  });

  revalidateChecklist(existing.projectId, existing.type);
}

/** Keeps "Last done" on the item equal to its newest log (null once none are left). */
async function syncLastDone(itemId: string) {
  const { _max } = await prisma.checklistOccurrence.aggregate({ where: { checklistItemId: itemId }, _max: { date: true } });
  await prisma.checklistItem.update({ where: { id: itemId }, data: { actualDate: _max.date } });
}

export async function deleteChecklistOccurrence(occurrenceId: string) {
  const existing = await prisma.checklistOccurrence.findUniqueOrThrow({ where: { id: occurrenceId }, include: { checklistItem: true, files: { select: { id: true } } } });
  const { checklistItem: item, files, ...occurrence } = existing;
  const user = await requireModuleWrite(item.projectId, configFor(item.type).moduleName);

  // Its uploaded evidence goes with it (also from storage, not just the row).
  for (const f of files) await removeEvidenceFile(f.id);

  await prisma.checklistOccurrence.delete({ where: { id: occurrenceId } });
  await syncLastDone(item.id);

  await writeAudit({
    actor: user,
    projectId: item.projectId,
    action: "delete",
    entityType: "ChecklistOccurrence",
    entityId: occurrenceId,
    summary: `Removed a log of "${item.itemText.slice(0, 60)}"`,
    diff: { before: occurrence },
  });

  revalidateChecklist(item.projectId, item.type);
}

/** Special-case escape hatch: a project-specific step the fixed template doesn't cover. */
export async function createChecklistItem(projectId: string, checklistType: ChecklistType, stage: string, itemText: string) {
  const config = configFor(checklistType);
  const user = await requireModuleWrite(projectId, config.moduleName);
  if (!config.stageOrder.includes(stage)) throw new UserError(`"${stage}" isn't a ${config.stageLabel.toLowerCase()} of the ${config.label}.`);
  const text = itemText.trim();
  if (!text) throw new UserError("The item needs some wording.");

  const { _max } = await prisma.checklistItem.aggregate({
    where: { projectId, type: checklistType },
    _max: { order: true },
  });

  const created = await prisma.checklistItem.create({
    data: {
      projectId,
      type: checklistType,
      order: (_max.order ?? 0) + 1,
      stage,
      itemText: text,
      isCustom: true,
    },
  });

  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "ChecklistItem",
    entityId: created.id,
    summary: `Added a custom checklist item to "${stage}": "${text.slice(0, 60)}"`,
  });

  revalidateChecklist(projectId, checklistType);
}

export async function deleteChecklistItem(itemId: string) {
  const existing = await prisma.checklistItem.findUniqueOrThrow({ where: { id: itemId } });
  const user = await requireModuleWrite(existing.projectId, configFor(existing.type).moduleName);

  if (!existing.isCustom) {
    throw new UserError("Fixed template items can't be deleted — only custom items you added.");
  }

  await prisma.checklistItem.delete({ where: { id: itemId } });

  await writeAudit({
    actor: user,
    projectId: existing.projectId,
    action: "delete",
    entityType: "ChecklistItem",
    entityId: itemId,
    summary: `Deleted custom checklist item "${existing.itemText.slice(0, 60)}"`,
    diff: { before: existing },
  });

  revalidateChecklist(existing.projectId, existing.type);
}

const formText = (formData: FormData, key: string) => {
  const v = formData.get(key);
  return typeof v === "string" ? v : "";
};
const formFile = (formData: FormData): File | null => {
  const v = formData.get("file");
  return v && typeof v === "object" && "arrayBuffer" in v && (v as File).size > 0 ? (v as File) : null;
};

/**
 * "Complete with evidence": one action marks the item Completed, dates it
 * (today by default), makes the person doing it the owner (when their account
 * is linked to a Person), and attaches the evidence: a link, or a file that's
 * stored and linked (lib/evidence-files.ts).
 */
export async function completeChecklistItemWithEvidence(itemId: string, formData: FormData) {
  const existing = await prisma.checklistItem.findUniqueOrThrow({ where: { id: itemId } });
  const user = await requireModuleWrite(existing.projectId, configFor(existing.type).moduleName);
  if (existing.isRecurring) throw new UserError("An ongoing cadence item is logged, not completed. Use Log instead.");

  const file = formFile(formData);
  let link = normalizeLink(formText(formData, "link"));
  if (!file && !link) throw new UserError("Add a link or a file as evidence.");
  const date = parseDateInput(formText(formData, "date")) ?? new Date(new Date().setHours(0, 0, 0, 0));
  const note = formText(formData, "notes").trim();

  if (file) link = (await saveEvidenceFile({ projectId: existing.projectId, file, uploadedBy: user.name, checklistItemId: itemId })).url;
  const me = await prisma.person.findUnique({ where: { userId: user.id }, select: { id: true } });

  await prisma.checklistItem.update({
    where: { id: itemId },
    data: {
      status: "COMPLETED",
      actualDate: date,
      link,
      ownerPersonId: me?.id ?? existing.ownerPersonId,
      notes: note ? [existing.notes, note].filter(Boolean).join("\n") : existing.notes,
      // A person completed it now, so it's no longer the portal's doing.
      autoRule: null,
      autoSnapshot: Prisma.DbNull,
    },
  });

  await writeAudit({
    actor: user,
    projectId: existing.projectId,
    action: "update",
    entityType: "ChecklistItem",
    entityId: itemId,
    summary: `Completed "${existing.itemText.slice(0, 60)}" with ${file ? `the file ${file.name}` : "a link"} as evidence`,
    diff: { before: { status: existing.status, actualDate: existing.actualDate, link: existing.link, ownerPersonId: existing.ownerPersonId } },
  });
  revalidateChecklist(existing.projectId, existing.type);
}

/** Logs one occurrence of a recurring item with a link or an uploaded file as its evidence. */
export async function logChecklistOccurrenceWithEvidence(itemId: string, formData: FormData) {
  const existing = await prisma.checklistItem.findUniqueOrThrow({ where: { id: itemId } });
  const user = await requireModuleWrite(existing.projectId, configFor(existing.type).moduleName);
  if (!existing.isRecurring) throw new UserError("Only an ongoing cadence item can be logged.");

  const date = parseDateInput(formText(formData, "date"));
  if (!date) throw new UserError("Choose the date it happened.");
  const file = formFile(formData);
  const link = file ? null : normalizeLink(formText(formData, "link"));
  if (!file && !link) throw new UserError("Add a link or a file as evidence.");

  const saved = file ? await saveEvidenceFile({ projectId: existing.projectId, file, uploadedBy: user.name }) : null;
  const sprint = await prisma.sprint.findFirst({
    where: { projectId: existing.projectId, startDate: { lte: date }, endDate: { gte: date } },
    orderBy: { startDate: "desc" },
    select: { id: true },
  });
  const created = await prisma.checklistOccurrence.create({
    data: {
      checklistItemId: itemId,
      date,
      link: saved?.url ?? (link as string),
      notes: formText(formData, "notes").trim() || null,
      sprintId: sprint?.id ?? null,
      recordedByName: user.name,
    },
  });
  if (saved) await prisma.evidenceFile.update({ where: { id: saved.id }, data: { occurrenceId: created.id } });
  await syncLastDone(itemId);

  await writeAudit({
    actor: user,
    projectId: existing.projectId,
    action: "create",
    entityType: "ChecklistOccurrence",
    entityId: created.id,
    summary: `Logged "${existing.itemText.slice(0, 60)}"${saved ? ` with the file ${saved.fileName}` : ""}`,
  });
  revalidateChecklist(existing.projectId, existing.type);
}
