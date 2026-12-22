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

function revalidateDecisions(presalesProjectId: string) {
  revalidatePath(`/presales/${presalesProjectId}`);
  revalidatePath("/presales"); // last-activity (stale) flags on the pipeline board
}

// Bumps the parent's updatedAt so it doubles as a "last activity" signal —
// used by the board's Stale badge and the Reminders system.
function touchPresalesProject(presalesProjectId: string) {
  return prisma.presalesProject.update({ where: { id: presalesProjectId }, data: { updatedAt: new Date() } });
}

export async function createPresalesDecision(presalesProjectId: string, input?: { decision?: string; rationale?: string; date?: string | null }) {
  const user = await requirePresalesWrite();

  const count = await prisma.presalesDecisionItem.count({ where: { presalesProjectId } });
  const created = await prisma.presalesDecisionItem.create({
    data: {
      presalesProjectId,
      decision: input?.decision?.trim() || "New decision",
      rationale: input?.rationale?.trim() || null,
      date: input?.date ? parseDateInput(input.date) : new Date(),
      order: count,
    },
  });
  await touchPresalesProject(presalesProjectId);

  await writeAudit({
    actor: user,
    action: "create",
    entityType: "PresalesDecisionItem",
    entityId: created.id,
    summary: `Added presales decision "${created.decision.slice(0, 60)}"`,
  });

  revalidateDecisions(presalesProjectId);
}

export async function updatePresalesDecision(
  id: string,
  presalesProjectId: string,
  data: Partial<{
    date: string | null;
    decision: string;
    rationale: string;
    decidedBy: string;
    decidedByPersonId: string | null;
    notes: string;
  }>
) {
  const existing = await prisma.presalesDecisionItem.findUniqueOrThrow({ where: { id } });
  const user = await requirePresalesWrite();

  await prisma.presalesDecisionItem.update({
    where: { id },
    data: {
      ...(data.date !== undefined ? { date: parseDateInput(data.date) } : {}),
      ...(data.decision !== undefined ? { decision: data.decision } : {}),
      ...(data.rationale !== undefined ? { rationale: data.rationale || null } : {}),
      ...(data.decidedBy !== undefined ? { decidedBy: data.decidedBy || null } : {}),
      ...(data.decidedByPersonId !== undefined ? { decidedByPersonId: data.decidedByPersonId } : {}),
      ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
    },
  });
  await touchPresalesProject(existing.presalesProjectId);

  await writeAudit({
    actor: user,
    action: "update",
    entityType: "PresalesDecisionItem",
    entityId: id,
    summary: `Updated presales decision "${existing.decision.slice(0, 60)}"`,
    diff: { before: existing, changes: data },
  });

  revalidateDecisions(existing.presalesProjectId);
}

export async function deletePresalesDecision(id: string, _presalesProjectId: string) {
  const existing = await prisma.presalesDecisionItem.findUniqueOrThrow({ where: { id } });
  const user = await requirePresalesWrite();

  await prisma.presalesDecisionItem.delete({ where: { id } });
  await touchPresalesProject(existing.presalesProjectId);

  await writeAudit({
    actor: user,
    action: "delete",
    entityType: "PresalesDecisionItem",
    entityId: id,
    summary: `Deleted presales decision "${existing.decision.slice(0, 60)}"`,
    diff: { before: existing },
  });

  revalidateDecisions(existing.presalesProjectId);
}
