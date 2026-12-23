import { can, type AccessSubject } from "@/lib/access-core";

/**
 * Whether someone gets the daily digest when they haven't chosen (User.emailDigest
 * is null). PMs do; anyone who owns checklist or action items does; Super Admin
 * and TPM don't, since their reminder list covers every project — they can turn
 * it on in Settings.
 */
export function digestDefaultOn(who: AccessSubject, hasLinkedPerson: boolean): boolean {
  if (can(who, "projects.lead")) return true;
  if (can(who, "reminders.receive")) return false;
  return hasLinkedPerson;
}
