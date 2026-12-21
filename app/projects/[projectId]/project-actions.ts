"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { UserError } from "@/lib/user-error";

/** Total contract value — a Milestones & Payments input (tranche amounts), editable by anyone with MILESTONES write. */
export async function updateProjectFinancials(projectId: string, data: { contractValue: number }) {
  const user = await requireModuleWrite(projectId, "MILESTONES");
  if (!Number.isFinite(data.contractValue) || data.contractValue < 0) throw new UserError("Contract value must be zero or more.");

  const before = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { contractValue: true } });
  await prisma.project.update({ where: { id: projectId }, data: { contractValue: data.contractValue } });

  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "Project",
    entityId: projectId,
    summary: "Updated the total contract value",
    diff: { before, changes: data },
  });

  revalidatePath(`/projects/${projectId}/milestones`);
  revalidatePath(`/projects/${projectId}/change-requests`);
  revalidatePath(`/projects/${projectId}/dashboard`);
  revalidatePath(`/projects/${projectId}/activity`);
}
