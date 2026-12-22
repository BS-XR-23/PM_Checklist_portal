"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireModuleWrite, requireProjectAccess, writeAudit, type CurrentUser } from "@/lib/rbac";
import { notify, personUserId, projectPmUserIds } from "@/lib/notify";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

// Escalation is a flag on a risk/issue or an action item (Cleanup M7) — the
// TPM's write path, and the PM's too. It replaced the separate Escalations
// tab, which duplicated issues and action items.

export type EscalationKind = "risk" | "action";

async function authorize(projectId: string, kind: EscalationKind): Promise<CurrentUser> {
  const user = await requireProjectAccess(projectId);
  if (can(user, "projects.oversee")) return user;
  if (can(user, "projects.lead")) return requireModuleWrite(projectId, kind === "risk" ? "RISK_REGISTER" : "ACTION_ITEMS");
  throw new UserError("Only the project's PM, an Admin or a Super Admin can escalate.");
}

export async function setEscalation(kind: EscalationKind, id: string, escalate: boolean, note?: string) {
  const item =
    kind === "risk"
      ? await prisma.riskItem.findUniqueOrThrow({ where: { id }, select: { projectId: true, description: true, ownerPersonId: true, escalatedAt: true } })
      : await prisma.actionItem.findUniqueOrThrow({ where: { id }, select: { projectId: true, description: true, ownerPersonId: true, escalatedAt: true } });
  const user = await authorize(item.projectId, kind);
  if (escalate === !!item.escalatedAt) return;

  const now = new Date();
  const data = escalate
    ? { escalatedAt: now, escalatedBy: user.name, escalationNote: note?.trim() || null }
    : { escalatedAt: null, escalatedBy: null, escalationNote: null };
  if (kind === "risk") await prisma.riskItem.update({ where: { id }, data });
  else await prisma.actionItem.update({ where: { id }, data });

  const label = kind === "risk" ? "risk" : "action item";
  await writeAudit({
    actor: user,
    projectId: item.projectId,
    action: "update",
    entityType: kind === "risk" ? "RiskItem" : "ActionItem",
    entityId: id,
    summary: `${escalate ? "Escalated" : "De-escalated"} ${label} "${item.description.slice(0, 60)}"${escalate && note?.trim() ? `: ${note.trim().slice(0, 120)}` : ""}`,
  });

  if (escalate) {
    try {
      const owner = await personUserId(item.ownerPersonId);
      await notify({
        userIds: [...(await projectPmUserIds(item.projectId)), ...(owner ? [owner] : [])],
        excludeUserIds: [user.id],
        projectId: item.projectId,
        type: "ESCALATED",
        title: `Escalated by ${user.name}: ${item.description.slice(0, 80)}`,
        body: note?.trim() || `This ${label} was escalated and needs attention.`,
        href: kind === "risk" ? `/projects/${item.projectId}/risks?item=${id}` : `/projects/${item.projectId}/decisions#action-items`,
        dedupeKey: `escalated:${kind}:${id}:${now.toISOString()}`,
      });
    } catch (err) {
      console.error("[alerts] escalation alert failed", err);
    }
  }

  revalidatePath(`/projects/${item.projectId}/${kind === "risk" ? "risks" : "decisions"}`);
  revalidatePath(`/projects/${item.projectId}/dashboard`);
  revalidatePath(`/projects/${item.projectId}/activity`);
}
