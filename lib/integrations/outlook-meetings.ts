import "server-only";
import type { ProjectIntegration } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logAutoOccurrence } from "@/lib/auto-evidence";
import { DEFAULT_MEETING_RULES, matchMeeting, readMicrosoftConfig } from "@/lib/integrations/core";
import { graph, microsoftSettings } from "@/lib/integrations/msgraph";
import { recordSync, type SyncOutcome } from "@/lib/integrations/store";

// Meeting evidence from Outlook (Phase 4): every hour, reads the last two
// weeks of the PM's calendar and logs each finished meeting whose title names
// the project and a ceremony ("Sprint review – Acme VR") on the matching
// recurring checklist item, with the meeting as the evidence link. A day that
// already has a log for that item is left alone, and the same meeting is
// never logged twice.

const LOOKBACK_DAYS = 14;
const MAX_EVENTS = 1000;

type GraphEvent = {
  subject?: string;
  isCancelled?: boolean;
  webLink?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
};

/** Graph gives "2026-12-10T09:00:00.0000000" with the zone apart; we ask for UTC. */
export function graphDate(v: { dateTime?: string } | undefined): Date | null {
  if (!v?.dateTime) return null;
  const s = /[zZ]|[+-]\d\d:\d\d$/.test(v.dateTime) ? v.dateTime : `${v.dateTime}Z`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function defaultMailbox(projectId: string): Promise<string | null> {
  const pm = await prisma.projectMembership.findFirst({ where: { projectId, accessRole: "PM", user: { isActive: true } }, orderBy: { createdAt: "asc" }, select: { user: { select: { email: true } } } });
  return pm?.user.email ?? null;
}

export async function syncProjectMeetings(integration: ProjectIntegration, trigger: string, now = new Date()): Promise<SyncOutcome> {
  return recordSync(integration, "meetings", trigger, async () => {
    if (!microsoftSettings()) return { status: "FAILED", message: "Microsoft 365 isn't set up for the portal yet (ask IT for the app registration)." };
    const cfg = readMicrosoftConfig(integration.config).meetings;
    const project = await prisma.project.findUniqueOrThrow({ where: { id: integration.projectId }, select: { name: true } });
    const mailbox = cfg.mailbox || (await defaultMailbox(integration.projectId));
    if (!mailbox) return { status: "FAILED", message: "No calendar to read: set the mailbox, or add a PM to the project." };
    const tag = cfg.tag || project.name;

    const start = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000).toISOString();
    const params = new URLSearchParams({ startDateTime: start, endDateTime: now.toISOString(), $select: "subject,isCancelled,webLink,start,end", $top: "100", $orderby: "start/dateTime" });
    let next: string | null = `/users/${encodeURIComponent(mailbox)}/calendarView?${params.toString()}`;
    const events: GraphEvent[] = [];
    while (next && events.length < MAX_EVENTS) {
      const page: { value?: GraphEvent[]; "@odata.nextLink"?: string } = await graph(next, { headers: { Prefer: 'outlook.timezone="UTC"' } });
      events.push(...(page.value ?? []));
      next = page["@odata.nextLink"] ?? null;
    }

    let logged = 0;
    let matched = 0;
    const errors: string[] = [];
    for (const e of events) {
      if (e.isCancelled || !e.subject || !e.webLink) continue;
      const end = graphDate(e.end);
      const begin = graphDate(e.start);
      if (!begin || !end || end > now) continue; // only meetings that have happened
      const rule = matchMeeting(e.subject, tag, DEFAULT_MEETING_RULES);
      if (!rule) continue;
      matched++;
      try {
        const did = await logAutoOccurrence({
          projectId: integration.projectId,
          qmsRef: rule.qmsRef,
          date: begin,
          link: e.webLink,
          notes: `Outlook meeting "${e.subject.slice(0, 150)}"`,
          skipIfLoggedThatDay: true,
        });
        if (did) logged++;
      } catch (err) {
        errors.push(`${e.subject.slice(0, 80)}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return {
      status: errors.length ? (logged ? "PARTIAL" : "FAILED") : "SUCCESS",
      message: `Read ${events.length} meeting(s) from ${mailbox}; ${matched} matched "${tag}" and a ceremony; ${logged} logged as evidence.`,
      changes: logged,
      errors,
    };
  });
}

/** The hourly job: every project with meeting evidence switched on. */
export async function runMeetingSyncs(): Promise<string> {
  if (!microsoftSettings()) return "Microsoft 365 isn't set up; nothing to read.";
  const integrations = await prisma.projectIntegration.findMany({ where: { kind: "MICROSOFT", enabled: true, project: { status: "ACTIVE", deletedAt: null } } });
  const on = integrations.filter((i) => readMicrosoftConfig(i.config).meetings.enabled);
  let logged = 0;
  let failed = 0;
  for (const i of on) {
    const r = await syncProjectMeetings(i, "schedule");
    logged += r.changes ?? 0;
    if (r.status === "FAILED") failed++;
  }
  return `Checked ${on.length} project calendar(s); logged ${logged} meeting(s)${failed ? `, ${failed} failed` : ""}.`;
}
