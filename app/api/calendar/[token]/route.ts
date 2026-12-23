import { prisma } from "@/lib/prisma";
import { buildCalendar, type IcsEvent } from "@/lib/ics";
import { appBaseUrl } from "@/lib/email";
import { isMilestoneDone, milestoneDueDate } from "@/lib/milestones";
import { CHECKLIST_TYPE_BY_KEY, type ChecklistType } from "@/lib/checklist-types";
import { canByLevel } from "@/lib/access-core";

export const dynamic = "force-dynamic";

function checklistHref(projectId: string, type: string): string {
  return `/projects/${projectId}/checklist/${CHECKLIST_TYPE_BY_KEY[type as ChecklistType]?.routeSegment ?? "pm"}`;
}

/**
 * Private .ics feed (Settings → Calendar feed). The token is the only
 * credential, so it's long, random, revocable, and only ever shows the
 * owner's own work: every open item on projects they manage as PM, and
 * items assigned to them anywhere. Access is re-checked on every fetch, so
 * a deactivated account or a removed membership drops out at once.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const params = await ctx.params;
  const token = params.token.replace(/\.ics$/, "");
  if (token.length < 32) return new Response("Not found", { status: 404 });
  const user = await prisma.user.findUnique({
    where: { calendarToken: token },
    select: { id: true, name: true, isActive: true, level: true, person: { select: { id: true } } },
  });
  if (!user || !user.isActive) return new Response("Not found", { status: 404 });

  const activeProject = { status: "ACTIVE" as const, deletedAt: null };
  const pmProjectIds =
    canByLevel(user, "projects.pmCandidate")
      ? (await prisma.projectMembership.findMany({ where: { userId: user.id, accessRole: "PM", project: activeProject }, select: { projectId: true } })).map((m) => m.projectId)
      : [];
  const personId = user.person?.id ?? null;
  const openChecklist = { isRecurring: false, plannedDate: { not: null }, status: { notIn: ["COMPLETED", "NOT_APPLICABLE"] } };

  const [checklist, milestones, actions] = await Promise.all([
    prisma.checklistItem.findMany({
      where: {
        ...openChecklist,
        project: activeProject,
        OR: [{ projectId: { in: pmProjectIds } }, ...(personId ? [{ ownerPersonId: personId }] : [])],
      },
      select: { id: true, itemText: true, stage: true, type: true, plannedDate: true, projectId: true, project: { select: { name: true } } },
    }),
    pmProjectIds.length
      ? prisma.milestone.findMany({
          where: { projectId: { in: pmProjectIds } },
          select: { id: true, name: true, status: true, plannedDate: true, forecastDate: true, projectId: true, project: { select: { name: true } } },
        })
      : Promise.resolve([]),
    prisma.actionItem.findMany({
      where: {
        status: { not: "Done" },
        dueDate: { not: null },
        project: activeProject,
        OR: [{ projectId: { in: pmProjectIds } }, ...(personId ? [{ ownerPersonId: personId }] : [])],
      },
      select: { id: true, description: true, dueDate: true, projectId: true, project: { select: { name: true } } },
    }),
  ]);

  const base = appBaseUrl();
  const events: IcsEvent[] = [];
  for (const c of checklist) {
    events.push({
      uid: `checklist-${c.id}@pm-portal`,
      date: c.plannedDate as Date,
      summary: `[${c.project.name}] ${c.itemText}`,
      description: `${c.stage} · ${CHECKLIST_TYPE_BY_KEY[c.type as ChecklistType]?.label ?? c.type}`,
      url: `${base}${checklistHref(c.projectId, c.type)}`,
    });
  }
  for (const m of milestones) {
    const due = milestoneDueDate(m);
    if (!due || isMilestoneDone(m)) continue;
    events.push({ uid: `milestone-${m.id}@pm-portal`, date: due, summary: `[${m.project.name}] Milestone: ${m.name}`, url: `${base}/projects/${m.projectId}/milestones` });
  }
  for (const a of actions) {
    events.push({ uid: `action-${a.id}@pm-portal`, date: a.dueDate as Date, summary: `[${a.project.name}] Action: ${a.description}`, url: `${base}/projects/${a.projectId}/decisions#action-items` });
  }

  return new Response(buildCalendar(`PM Portal — ${user.name}`, events), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900" },
  });
}
