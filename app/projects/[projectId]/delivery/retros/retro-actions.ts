"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { parseDateInput } from "@/lib/format";
import { CADENCE, logAutoOccurrenceSafely, projectUrl } from "@/lib/auto-evidence";
import { DEFAULT_OPEN_HOURS, RETRO_FORMAT_BY_KEY, clampOpenHours, cleanColumns, summarizeRetro } from "@/lib/retro";
import { UserError } from "@/lib/user-error";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function revalidateRetros(projectId: string, retroId?: string) {
  revalidatePath(`/projects/${projectId}/delivery/retros`);
  if (retroId) revalidatePath(`/projects/${projectId}/delivery/retros/${retroId}`);
}

async function loadRetroForWrite(retroId: string) {
  const retro = await prisma.retro.findUniqueOrThrow({ where: { id: retroId } });
  const user = await requireModuleWrite(retro.projectId, "DELIVERY");
  return { retro, user };
}

export async function createRetro(
  projectId: string,
  input: { title: string; format: string; columns?: string[]; sprintId?: string | null; openHours?: number }
): Promise<{ id: string }> {
  const user = await requireModuleWrite(projectId, "DELIVERY");
  const format = RETRO_FORMAT_BY_KEY[input.format];
  if (!format) throw new UserError("Pick a retro format.");
  const title = input.title.trim().slice(0, 120);
  if (!title) throw new UserError("Give the retro a title.");
  let sprintId: string | null = null;
  if (input.sprintId) {
    const sprint = await prisma.sprint.findFirst({ where: { id: input.sprintId, projectId }, select: { id: true } });
    if (!sprint) throw new UserError("That sprint isn't on this project.");
    sprintId = sprint.id;
  }

  const retro = await prisma.retro.create({
    data: {
      projectId,
      sprintId,
      title,
      format: format.key,
      columns: cleanColumns(input.columns, format),
      token: randomBytes(24).toString("base64url"),
      expiresAt: new Date(Date.now() + clampOpenHours(input.openHours) * HOUR_MS),
      createdBy: user.name,
    },
    select: { id: true },
  });
  await writeAudit({ actor: user, projectId, action: "create", entityType: "Retro", entityId: retro.id, summary: `Created retro "${title}"` });
  revalidateRetros(projectId);
  return retro;
}

export async function setRetroCardHidden(cardId: string, hidden: boolean) {
  const card = await prisma.retroCard.findUniqueOrThrow({ where: { id: cardId }, select: { id: true, retroId: true, text: true } });
  const { retro, user } = await loadRetroForWrite(card.retroId);
  await prisma.retroCard.update({ where: { id: cardId }, data: { hidden } });
  await writeAudit({
    actor: user,
    projectId: retro.projectId,
    action: "update",
    entityType: "RetroCard",
    entityId: cardId,
    summary: `${hidden ? "Hid" : "Showed"} a card on retro "${retro.title}": "${card.text.slice(0, 60)}"`,
  });
  revalidateRetros(retro.projectId, retro.id);
}

/** Turns a card into an action item on the Decisions tab, linked back to the card. */
export async function retroCardToActionItem(cardId: string, input: { description?: string; ownerPersonId?: string | null; dueDate?: string | null }) {
  const card = await prisma.retroCard.findUniqueOrThrow({ where: { id: cardId } });
  const { retro } = await loadRetroForWrite(card.retroId);
  const user = await requireModuleWrite(retro.projectId, "ACTION_ITEMS");
  if (card.actionItemId) throw new UserError("This card already has an action item.");
  const description = (input.description ?? card.text).trim().slice(0, 1000);
  if (!description) throw new UserError("Describe the action.");
  if (input.ownerPersonId && !(await prisma.person.findUnique({ where: { id: input.ownerPersonId }, select: { id: true } }))) throw new UserError("Pick someone from the list.");

  const order = (await prisma.actionItem.aggregate({ where: { projectId: retro.projectId }, _max: { order: true } }))._max.order ?? 0;
  const item = await prisma.actionItem.create({
    data: {
      projectId: retro.projectId,
      description,
      ownerPersonId: input.ownerPersonId || null,
      dueDate: input.dueDate ? parseDateInput(input.dueDate) : new Date(new Date().setHours(0, 0, 0, 0) + 7 * DAY_MS),
      order: order + 1,
      notes: `From the retro "${retro.title}".`,
    },
  });
  await prisma.retroCard.update({ where: { id: cardId }, data: { actionItemId: item.id } });
  await writeAudit({
    actor: user,
    projectId: retro.projectId,
    action: "create",
    entityType: "ActionItem",
    entityId: item.id,
    summary: `Added action item "${description.slice(0, 60)}" from retro "${retro.title}"`,
  });
  revalidateRetros(retro.projectId, retro.id);
  revalidatePath(`/projects/${retro.projectId}/decisions`);
}

/** Closes the link, keeps the summary, and logs the retro as the cadence item's evidence (QMS Q28). */
export async function closeRetro(retroId: string) {
  const { retro, user } = await loadRetroForWrite(retroId);
  if (retro.closedAt) throw new UserError("This retro is already closed.");
  const [cards, votes, ratings] = await Promise.all([
    prisma.retroCard.findMany({ where: { retroId } }),
    prisma.retroVote.findMany({ where: { retroId }, select: { cardId: true, voterKey: true } }),
    prisma.retroRating.findMany({ where: { retroId }, select: { voterKey: true, rating: true } }),
  ]);
  const summary = summarizeRetro({
    columns: retro.columns,
    cards,
    votes,
    ratings,
    cardAuthors: cards.map((c) => c.authorKey).filter((k): k is string => !!k),
  });
  await prisma.retro.update({ where: { id: retroId }, data: { closedAt: new Date(), summary } });
  await writeAudit({ actor: user, projectId: retro.projectId, action: "update", entityType: "Retro", entityId: retroId, summary: `Closed retro "${retro.title}"` });

  await logAutoOccurrenceSafely({
    projectId: retro.projectId,
    qmsRef: CADENCE.retro,
    date: new Date(),
    link: projectUrl(retro.projectId, `delivery/retros/${retroId}`),
    notes: `Retro "${retro.title}" closed: ${summary.cards} card(s) from ${summary.participants} people, ${summary.actionItems} action item(s)${summary.averageRating != null ? `, sprint rated ${summary.averageRating}/5` : ""}.`,
    sprintId: retro.sprintId,
  });
  revalidateRetros(retro.projectId, retroId);
}

/** Reopens a closed or expired retro for a few more hours (the default open time unless given). */
export async function reopenRetro(retroId: string, hours?: number) {
  const { retro, user } = await loadRetroForWrite(retroId);
  await prisma.retro.update({ where: { id: retroId }, data: { closedAt: null, summary: Prisma.DbNull, expiresAt: new Date(Date.now() + clampOpenHours(hours ?? DEFAULT_OPEN_HOURS) * HOUR_MS) } });
  await writeAudit({ actor: user, projectId: retro.projectId, action: "update", entityType: "Retro", entityId: retroId, summary: `Reopened retro "${retro.title}"` });
  revalidateRetros(retro.projectId, retroId);
}

/** A new link: the old one stops working (if it was shared too widely). */
export async function rotateRetroLink(retroId: string) {
  const { retro, user } = await loadRetroForWrite(retroId);
  await prisma.retro.update({ where: { id: retroId }, data: { token: randomBytes(24).toString("base64url") } });
  await writeAudit({ actor: user, projectId: retro.projectId, action: "update", entityType: "Retro", entityId: retroId, summary: `Made a new link for retro "${retro.title}"` });
  revalidateRetros(retro.projectId, retroId);
}

export async function deleteRetro(retroId: string) {
  const { retro, user } = await loadRetroForWrite(retroId);
  await prisma.retro.delete({ where: { id: retroId } });
  await writeAudit({ actor: user, projectId: retro.projectId, action: "delete", entityType: "Retro", entityId: retroId, summary: `Deleted retro "${retro.title}" (its action items stay)` });
  revalidateRetros(retro.projectId);
}
