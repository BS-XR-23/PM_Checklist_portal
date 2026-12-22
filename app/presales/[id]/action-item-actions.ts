"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { parseDateInput } from "@/lib/format";
import { requireUser, writeAudit } from "@/lib/rbac";
import { UserError } from "@/lib/user-error";
import { canWritePresales } from "@/lib/presales-pipeline";

async function requirePresalesWrite() {
  const user = await requireUser();
  if (!canWritePresales(user.role)) {
    throw new UserError("Only a PM, an Admin or a Super Admin can manage presales opportunities.");
  }
  return user;
}

function revalidateActionItems(presalesProjectId: string) {
  revalidatePath(`/presales/${presalesProjectId}`);
  revalidatePath("/presales"); // the pipeline board shows each deal's next step
}

// Bumps the parent's updatedAt so it doubles as a "last activity" signal —
// used by the board's Stale badge and the Reminders system.
function touchPresalesProject(presalesProjectId: string) {
  return prisma.presalesProject.update({ where: { id: presalesProjectId }, data: { updatedAt: new Date() } });
}

export async function createPresalesActionItem(
  presalesProjectId: string,
  input?: { description?: string; dueDate?: string | null; ownerPersonId?: string | null }
) {
  const user = await requirePresalesWrite();

  const count = await prisma.presalesActionItem.count({ where: { presalesProjectId } });
  const created = await prisma.presalesActionItem.create({
    data: {
      presalesProjectId,
      description: input?.description?.trim() || "New action item",
      dueDate: input?.dueDate ? parseDateInput(input.dueDate) : null,
      ownerPersonId: input?.ownerPersonId || null,
      order: count,
    },
  });
  await touchPresalesProject(presalesProjectId);

  await writeAudit({
    actor: user,
    action: "create",
    entityType: "PresalesActionItem",
    entityId: created.id,
    summary: `Added presales action item "${created.description.slice(0, 60)}"`,
  });

  revalidateActionItems(presalesProjectId);
}

export async function updatePresalesActionItem(
  id: string,
  presalesProjectId: string,
  data: Partial<{
    description: string;
    ownerPersonId: string | null;
    dueDate: string | null;
    status: string;
    notes: string;
  }>
) {
  const existing = await prisma.presalesActionItem.findUniqueOrThrow({ where: { id } });
  const user = await requirePresalesWrite();

  await prisma.presalesActionItem.update({
    where: { id },
    data: {
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.ownerPersonId !== undefined ? { ownerPersonId: data.ownerPersonId } : {}),
      ...(data.dueDate !== undefined ? { dueDate: parseDateInput(data.dueDate) } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
    },
  });
  await touchPresalesProject(existing.presalesProjectId);

  await writeAudit({
    actor: user,
    action: "update",
    entityType: "PresalesActionItem",
    entityId: id,
    summary: `Updated presales action item "${existing.description.slice(0, 60)}"`,
    diff: { before: existing, changes: data },
  });

  revalidateActionItems(existing.presalesProjectId);
}

export async function deletePresalesActionItem(id: string, _presalesProjectId: string) {
  const existing = await prisma.presalesActionItem.findUniqueOrThrow({ where: { id } });
  const user = await requirePresalesWrite();

  await prisma.presalesActionItem.delete({ where: { id } });
  await touchPresalesProject(existing.presalesProjectId);

  await writeAudit({
    actor: user,
    action: "delete",
    entityType: "PresalesActionItem",
    entityId: id,
    summary: `Deleted presales action item "${existing.description.slice(0, 60)}"`,
    diff: { before: existing },
  });

  revalidateActionItems(existing.presalesProjectId);
}
