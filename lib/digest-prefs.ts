import type { Role } from "@prisma/client";

/**
 * Whether someone gets the daily digest when they haven't chosen (User.emailDigest
 * is null). PMs do; anyone who owns checklist or action items does; Super Admin
 * and TPM don't, since their reminder list covers every project — they can turn
 * it on in Settings.
 */
export function digestDefaultOn(role: Role, hasLinkedPerson: boolean): boolean {
  if (role === "PM") return true;
  if (role === "ADMIN" || role === "TPM") return false;
  return hasLinkedPerson;
}
