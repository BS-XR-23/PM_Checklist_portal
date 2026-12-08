"use server";

import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, writeAudit } from "@/lib/rbac";

/** null = back to the default for your role. */
export async function setEmailDigest(value: boolean | null) {
  const user = await requireUser();
  await prisma.user.update({ where: { id: user.id }, data: { emailDigest: value } });
  revalidatePath("/settings");
}

export async function setEmailAlerts(value: boolean) {
  const user = await requireUser();
  await prisma.user.update({ where: { id: user.id }, data: { emailAlerts: value } });
  revalidatePath("/settings");
}

/** Creates (or replaces) your private calendar link; the old link stops working at once. */
export async function regenerateCalendarToken() {
  const user = await requireUser();
  const existing = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { calendarToken: true } });
  await prisma.user.update({ where: { id: user.id }, data: { calendarToken: randomBytes(24).toString("hex") } });
  await writeAudit({
    actor: user,
    action: "update",
    entityType: "User",
    entityId: user.id,
    summary: existing.calendarToken ? "Replaced their private calendar link" : "Created a private calendar link",
  });
  revalidatePath("/settings");
}

export async function revokeCalendarToken() {
  const user = await requireUser();
  await prisma.user.update({ where: { id: user.id }, data: { calendarToken: null } });
  await writeAudit({ actor: user, action: "update", entityType: "User", entityId: user.id, summary: "Turned off their private calendar link" });
  revalidatePath("/settings");
}
