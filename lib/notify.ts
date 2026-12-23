import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { alertEmail } from "@/lib/email-templates";
import { appBaseUrl, isEmailConfigured, sendEmail } from "@/lib/email";

export type NotifyInput = {
  userIds: string[];
  projectId?: string | null;
  type: string;
  title: string;
  body?: string | null;
  href?: string | null;
  /** Same key + same user = one alert, however many times this runs. */
  dedupeKey?: string | null;
  /** Skip these users (usually the person who made the change). */
  excludeUserIds?: string[];
};

/**
 * Creates one in-app alert per recipient and emails the ones who keep alert
 * emails on. Returns how many alerts were new and how many emails went out.
 * Never throws for a duplicate (already alerted) or an email failure — an
 * alert must never block the save that caused it.
 */
export async function notify(input: NotifyInput): Promise<{ created: number; emailed: number }> {
  const exclude = new Set(input.excludeUserIds ?? []);
  const ids = Array.from(new Set(input.userIds)).filter((id) => id && !exclude.has(id));
  if (ids.length === 0) return { created: 0, emailed: 0 };

  const users = await prisma.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, email: true, emailAlerts: true } });
  const projectName = input.projectId ? (await prisma.project.findUnique({ where: { id: input.projectId }, select: { name: true } }))?.name ?? null : null;

  let created = 0;
  let emailed = 0;
  for (const user of users) {
    let notificationId: string;
    try {
      const row = await prisma.notification.create({
        data: {
          userId: user.id,
          projectId: input.projectId ?? null,
          type: input.type,
          title: input.title,
          body: input.body ?? null,
          href: input.href ?? null,
          dedupeKey: input.dedupeKey ?? null,
        },
        select: { id: true },
      });
      notificationId = row.id;
      created++;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue; // already alerted
      throw err;
    }

    if (user.emailAlerts && isEmailConfigured()) {
      const mail = alertEmail({ title: input.title, body: input.body, href: input.href, projectName, baseUrl: appBaseUrl() });
      const result = await sendEmail({ to: user.email, ...mail });
      if (result.sent) {
        emailed++;
        await prisma.notification.update({ where: { id: notificationId }, data: { emailedAt: new Date() } });
      }
    }
  }
  return { created, emailed };
}

/** Active portal users who are PMs on this project. */
export async function projectPmUserIds(projectId: string): Promise<string[]> {
  const rows = await prisma.projectMembership.findMany({
    where: { projectId, accessRole: "PM", user: { isActive: true } },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

/** The portal account linked to a Person, if any. */
export async function personUserId(personId: string | null | undefined): Promise<string | null> {
  if (!personId) return null;
  const person = await prisma.person.findUnique({ where: { id: personId }, select: { userId: true } });
  return person?.userId ?? null;
}

/** Local calendar date as YYYY-MM-DD, for dedupe keys. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
