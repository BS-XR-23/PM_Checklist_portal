// Which part of the user guide (docs/USER_GUIDE.md) explains which page: the
// "?" in the sidebar (components/layout/help-panel.tsx, roadmap P5.5).
import type { Role } from "@prisma/client";
import { can } from "@/lib/access-core";

/**
 * The guide is written for BS23 staff: it explains how clients' and guests'
 * access is limited, competency figures and the internal reports. Clients and
 * guests are outside people, so they don't get it.
 */
export const canReadGuide = (role: Role) => can(role, "internal.read");

/** Shown when a page has no section of its own. */
export const DEFAULT_HELP_TOPIC = "4-getting-started";

/**
 * Page to guide heading, the first match wins, so a page comes before the
 * pages it's under. A topic is the heading's anchor in the guide.
 * lib/help.test.ts checks that every page has a line here and every topic is
 * in the guide.
 */
const PAGE_TOPICS: [page: RegExp, topic: string][] = [
  [/^\/projects$/, "5-projects-list"],
  [/^\/projects\/[^/]+\/dashboard$/, "6-inside-a-project--dashboard"],
  [/^\/projects\/[^/]+\/checklist\/qms$/, "qms-audit"],
  [/^\/projects\/[^/]+\/checklist\/[^/]+$/, "7-checklists"],
  [/^\/projects\/[^/]+\/milestones$/, "8-milestones--payments"],
  [/^\/projects\/[^/]+\/risks$/, "risk-register"],
  [/^\/projects\/[^/]+\/change-requests$/, "change-request-log"],
  [/^\/projects\/[^/]+\/dependencies$/, "10-dependencies"],
  [/^\/projects\/[^/]+\/delivery$/, "overview"],
  [/^\/projects\/[^/]+\/delivery\/tasks$/, "tasks-wbs"],
  [/^\/projects\/[^/]+\/delivery\/sprints$/, "sprints"],
  [/^\/projects\/[^/]+\/delivery\/retros(\/[^/]+)?$/, "29-sprint-retros"],
  [/^\/projects\/[^/]+\/delivery\/releases$/, "releases"],
  [/^\/projects\/[^/]+\/delivery\/code-reviews$/, "code-reviews"],
  [/^\/projects\/[^/]+\/delivery\/uat(\/draft)?$/, "uat"],
  [/^\/projects\/[^/]+\/pm-plan$/, "13-pm-plan"],
  [/^\/projects\/[^/]+\/decisions$/, "14-decisions--action-items"],
  [/^\/projects\/[^/]+\/reports$/, "28-reports-status-sprint-uat-and-cpi"],
  [/^\/projects\/[^/]+\/ai$/, "34-ai-assistant-experimental"],
  [/^\/projects\/[^/]+\/team$/, "portal-access"],
  [/^\/projects\/[^/]+\/resourcing$/, "staffing-plan"],
  [/^\/projects\/[^/]+\/setup\/integrations$/, "33-integrations-jira-microsoft-365-and-the-pipeline"],
  [/^\/projects\/[^/]+\/setup$/, "26-setup-tab"],
  [/^\/projects\/[^/]+\/activity$/, "17-activity-log"],
  [/^\/presales\/dashboard$/, "presales-dashboard"],
  [/^\/presales(\/|$)/, "18-presales-pipeline"],
  [/^\/portfolio$/, "20-portfolio"],
  [/^\/portfolio\/timeline$/, "timeline"],
  [/^\/portfolio\/summary$/, "summary"],
  [/^\/portfolio\/presales$/, "presales-dashboard"], // the old Presales tab: a redirect
  [/^\/clients(\/|$)/, "clients"],
  [/^\/lessons$/, "lessons-library"],
  [/^\/my-work$/, "21-my-work"],
  [/^\/my-projects$/, "my-projects"],
  [/^\/my-engagement$/, "19-my-engagement"],
  [/^\/(alerts|settings)$/, "27-alerts-email-digest-and-calendar"],
  [/^\/admin\/users(\/|$)/, "portal-accounts"],
  [/^\/admin\/people$/, "people"],
  [/^\/settings\/checklist-template$/, "checklist-template"],
  [/^\/settings\/project-roles$/, "project-roles"],
  [/^\/settings\/jobs$/, "jobs--email"],
  [/^\/settings\/audit-log$/, "audit-log"],
  [/^\/admin\/clients(\/|$)/, "clients"], // the old Manage clients screens: redirects
  [/^\/settings\/integrations$/, "integrations"],
  [/^\/settings\/general$/, "general-settings"],
];

/** The page's own topic, or null when no line above matches it. */
export function pageTopic(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  return PAGE_TOPICS.find(([page]) => page.test(path))?.[1] ?? null;
}

export const helpTopicFor = (pathname: string): string => pageTopic(pathname) ?? DEFAULT_HELP_TOPIC;

/** A link inside the guide: /help#<topic>, or null for any other link. */
export function topicFromHref(href: string | null): string | null {
  return href?.startsWith("/help#") ? decodeURIComponent(href.slice("/help#".length)) : null;
}

/** One guide section, as /api/help returns it. */
export type HelpTopic = { topic: string; title: string; html: string; parent: { topic: string; title: string } | null };
