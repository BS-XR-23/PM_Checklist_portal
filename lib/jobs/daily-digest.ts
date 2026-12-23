import "server-only";
import { prisma } from "@/lib/prisma";
import { getReminderItems } from "@/lib/notifications";
import { reminderBand } from "@/lib/calculations";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { digestEmail, type DigestEntry } from "@/lib/email-templates";
import { appBaseUrl, isEmailConfigured, sendEmail } from "@/lib/email";
import { digestDefaultOn } from "@/lib/digest-prefs";
import { can, LEADS_PROJECTS } from "@/lib/access-core";

/** Overdue and due-soon checklist and action items owned by one Person, on active projects. */
async function ownedEntries(personId: string, today: Date): Promise<DigestEntry[]> {
  const activeProject = { status: "ACTIVE" as const, deletedAt: null };
  const [checklist, actions] = await Promise.all([
    prisma.checklistItem.findMany({
      where: { ownerPersonId: personId, isRecurring: false, plannedDate: { not: null }, status: { notIn: ["COMPLETED", "NOT_APPLICABLE"] }, project: activeProject },
      include: { project: { select: { id: true, name: true } } },
    }),
    prisma.actionItem.findMany({
      where: { ownerPersonId: personId, dueDate: { not: null }, status: { not: "Done" }, project: activeProject },
      include: { project: { select: { id: true, name: true } } },
    }),
  ]);
  const entries: DigestEntry[] = [];
  for (const i of checklist) {
    const band = reminderBand(i.plannedDate, false, today);
    if (!band) continue;
    const route = CHECKLIST_TYPE_BY_KEY[i.type as ChecklistType]?.routeSegment ?? "pm";
    const href = `/projects/${i.project.id}/checklist/${route}`;
    entries.push({ band, contextLabel: i.project.name, itemText: i.itemText, context: i.stage, plannedDate: i.plannedDate as Date, href });
  }
  for (const a of actions) {
    const band = reminderBand(a.dueDate, false, today);
    if (!band) continue;
    entries.push({ band, contextLabel: a.project.name, itemText: a.description, context: "Action item", plannedDate: a.dueDate as Date, href: `/projects/${a.project.id}/decisions#action-items` });
  }
  return entries;
}

/** Sends each opted-in person one email of their overdue and due-soon items. People with nothing due get nothing. */
export async function runDailyDigest(today: Date = new Date()): Promise<string> {
  if (!isEmailConfigured()) return "Skipped: email is not configured (set SMTP_HOST).";

  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, email: true, name: true, role: true, level: true, presalesAccess: true, viewAllProjects: true, seesMoney: true, emailDigest: true, person: { select: { id: true } }, _count: { select: { memberships: { where: LEADS_PROJECTS } } } },
  });

  let sent = 0;
  let empty = 0;
  let failed = 0;
  for (const row of users) {
    const u = { ...row, leadsProjects: row._count.memberships > 0 };
    const on = u.emailDigest ?? digestDefaultOn(u, !!u.person);
    if (!on) continue;

    const entries: DigestEntry[] = [];
    if (can(u, "reminders.receive")) {
      const reminders = await getReminderItems({ id: u.id, email: u.email, name: u.name, role: u.role, level: u.level, presalesAccess: u.presalesAccess, viewAllProjects: u.viewAllProjects, seesMoney: u.seesMoney, leadsProjects: u.leadsProjects });
      entries.push(...reminders.map((r) => ({ band: r.band, contextLabel: r.contextLabel, itemText: r.itemText, context: r.context, plannedDate: r.plannedDate, href: r.href })));
    }
    if (u.person) {
      const seen = new Set(entries.map((e) => `${e.href}|${e.itemText}`));
      for (const e of await ownedEntries(u.person.id, today)) {
        if (!seen.has(`${e.href}|${e.itemText}`)) entries.push(e);
      }
    }
    if (entries.length === 0) {
      empty++;
      continue;
    }
    entries.sort((a, b) => (a.band !== b.band ? (a.band === "OVERDUE" ? -1 : 1) : a.plannedDate.getTime() - b.plannedDate.getTime()));

    const mail = digestEmail({ name: u.name, entries, baseUrl: appBaseUrl(), today });
    const result = await sendEmail({ to: u.email, ...mail });
    if (result.sent) sent++;
    else failed++;
  }
  if (failed > 0 && sent === 0) throw new Error(`All ${failed} digest emails failed to send. Check the SMTP settings.`);
  return `Sent ${sent} digest${sent === 1 ? "" : "s"}; ${empty} opted-in user${empty === 1 ? "" : "s"} had nothing due${failed ? `; ${failed} failed` : ""}.`;
}
