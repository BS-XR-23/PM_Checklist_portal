"use server";

import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { getPasswordChangeUser } from "@/lib/rbac";
import { newPasswordProblem } from "@/lib/password-reset-core";

/**
 * The first step after Reset password: choose a new password, which clears
 * mustChangePassword so the portal opens again. Returns what went wrong
 * rather than throwing it: production hides the text of thrown errors.
 */
export async function chooseNewPassword(next: string, confirm: string): Promise<{ ok: boolean; message: string }> {
  const user = await getPasswordChangeUser();
  if (!user) return { ok: false, message: "There's no password to choose: sign in again." };

  const problem = newPasswordProblem(next, confirm);
  if (problem) return { ok: false, message: problem };
  // The reset password may be the shared default: it can't be kept.
  if (user.passwordHash && (await bcrypt.compare(next, user.passwordHash))) {
    return { ok: false, message: "Choose a password different from the one you were given." };
  }

  const passwordHash = await bcrypt.hash(next, 10);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
  await prisma.auditLog.create({
    data: { actorId: user.id, actorRole: user.role, action: "update", entityType: "User", entityId: user.id, summary: "Chose a new password after a reset" },
  });
  return { ok: true, message: "Password changed." };
}
