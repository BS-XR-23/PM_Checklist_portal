// Jira REST client for the live sync (Phase 4). No DB and no server-only
// imports, and fetch is passed in, so jira-api.test.ts runs it against
// recorded responses.
//
// Works with Jira Cloud (email + API token, /rest/api/3/search/jql with page
// tokens) and Jira Server / Data Center (personal access token,
// /rest/api/2/search with startAt). Issues come back in the same JiraRow
// shape as the Phase 3 CSV import, so planJiraImport decides what changes.

import { isEpicType, pickStoryPoints, type JiraRow } from "@/lib/jira-import";
import type { JiraConfig } from "@/lib/integrations/core";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type JiraConnection = { config: JiraConfig; token: string; fetch?: FetchLike; timeoutMs?: number };

export type JiraSprint = { id: number; name: string; state: "active" | "future" | "closed"; startDate: string | null; endDate: string | null };

export type JiraIssue = { key: string; fields: Record<string, unknown> };

export const MAX_ISSUES = 5000;
const PAGE = 100;

export class JiraError extends Error {
  constructor(
    message: string,
    readonly status: number | null
  ) {
    super(message);
  }
}

function authHeader(c: JiraConnection): string {
  if (c.config.deployment === "cloud") return `Basic ${Buffer.from(`${c.config.email}:${c.token}`).toString("base64")}`;
  return `Bearer ${c.token}`;
}

async function errorText(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { errorMessages?: string[]; errors?: Record<string, string>; message?: string };
    const parts = [...(body.errorMessages ?? []), ...Object.values(body.errors ?? {}), ...(body.message ? [body.message] : [])];
    return parts.join(" ").slice(0, 400);
  } catch {
    return "";
  }
}

/** One GET against the Jira REST API, with the messages people need when it fails. */
export async function jiraGet<T>(c: JiraConnection, path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const url = new URL(`${c.config.baseUrl}${path}`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const doFetch = c.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(url.toString(), {
      headers: { Authorization: authHeader(c), Accept: "application/json" },
      signal: AbortSignal.timeout(c.timeoutMs ?? 20_000),
      cache: "no-store",
    });
  } catch (err) {
    throw new JiraError(`Couldn't reach Jira at ${c.config.baseUrl}: ${err instanceof Error ? err.message : String(err)}`, null);
  }
  if (res.ok) return (await res.json()) as T;
  const detail = await errorText(res);
  if (res.status === 401) throw new JiraError(`Jira refused the credentials (401). Check the ${c.config.deployment === "cloud" ? "email and API token" : "personal access token"}.`, 401);
  if (res.status === 403) throw new JiraError(`Jira says this account can't do that (403).${detail ? ` ${detail}` : ""}`, 403);
  if (res.status === 404) throw new JiraError(`Jira didn't recognise ${path} (404). Check the site address and whether Jira is Cloud or Server.`, 404);
  if (res.status === 400) throw new JiraError(`Jira rejected the request (400): ${detail || "check the project key or JQL filter."}`, 400);
  if (res.status === 429) throw new JiraError("Jira asked the portal to slow down (429). The next sync will try again.", 429);
  throw new JiraError(`Jira answered ${res.status}.${detail ? ` ${detail}` : ""}`, res.status);
}

export async function jiraMyself(c: JiraConnection): Promise<{ displayName: string }> {
  const me = await jiraGet<{ displayName?: string; name?: string; emailAddress?: string }>(c, "/rest/api/2/myself");
  return { displayName: me.displayName || me.name || me.emailAddress || "the token's account" };
}

type FieldDef = { id: string; name: string; schema?: { custom?: string } };

const SPRINT_SCHEMA = "com.pyxis.greenhopper.jira:gh-sprint";
const POINT_NAMES = ["story points", "story point estimate"];

/** The site's story point and sprint field ids (they're custom fields, numbered per site). */
export function pickJiraFields(fields: FieldDef[]): { storyPoints: string[]; sprint: string | null } {
  const storyPoints = POINT_NAMES.flatMap((n) => fields.filter((f) => f.name.trim().toLowerCase() === n).map((f) => f.id));
  const sprint = fields.find((f) => f.schema?.custom === SPRINT_SCHEMA)?.id ?? fields.find((f) => f.name.trim().toLowerCase() === "sprint")?.id ?? null;
  return { storyPoints: Array.from(new Set(storyPoints)), sprint };
}

export async function discoverJiraFields(c: JiraConnection): Promise<{ storyPoints: string[]; sprint: string | null }> {
  return pickJiraFields(await jiraGet<FieldDef[]>(c, "/rest/api/2/field"));
}

/** Every issue the JQL finds, up to MAX_ISSUES. */
export async function searchJiraIssues(c: JiraConnection, jql: string, fieldIds: string[]): Promise<{ issues: JiraIssue[]; truncated: boolean }> {
  const fields = fieldIds.join(",");
  const issues: JiraIssue[] = [];
  if (c.config.deployment === "cloud") {
    let nextPageToken: string | undefined;
    for (;;) {
      const page = await jiraGet<{ issues?: JiraIssue[]; nextPageToken?: string; isLast?: boolean }>(c, "/rest/api/3/search/jql", { jql, fields, maxResults: PAGE, nextPageToken });
      issues.push(...(page.issues ?? []));
      if (issues.length >= MAX_ISSUES) return { issues: issues.slice(0, MAX_ISSUES), truncated: true };
      if (page.isLast !== false || !page.nextPageToken || (page.issues ?? []).length === 0) break;
      nextPageToken = page.nextPageToken;
    }
    return { issues, truncated: false };
  }
  let startAt = 0;
  for (;;) {
    const page = await jiraGet<{ issues?: JiraIssue[]; total?: number }>(c, "/rest/api/2/search", { jql, fields, startAt, maxResults: PAGE });
    const got = page.issues ?? [];
    issues.push(...got);
    if (issues.length >= MAX_ISSUES) return { issues: issues.slice(0, MAX_ISSUES), truncated: true };
    startAt += got.length;
    if (got.length === 0 || startAt >= (page.total ?? 0)) break;
  }
  return { issues, truncated: false };
}

/** The first page only: enough to show the settings find issues, without reading them all. */
export async function probeJiraIssues(c: JiraConnection, jql: string): Promise<{ count: number; more: boolean; firstKey: string | null }> {
  const path = c.config.deployment === "cloud" ? "/rest/api/3/search/jql" : "/rest/api/2/search";
  const page = await jiraGet<{ issues?: JiraIssue[]; nextPageToken?: string; isLast?: boolean; total?: number }>(c, path, { jql, fields: "summary", maxResults: 50 });
  const issues = page.issues ?? [];
  const more = c.config.deployment === "cloud" ? page.isLast === false || !!page.nextPageToken : (page.total ?? 0) > issues.length;
  return { count: issues.length, more, firstKey: issues[0]?.key ?? null };
}

const STATES = ["active", "future", "closed"] as const;

/**
 * One value of the sprint field. Cloud sends objects; Server sends strings
 * like "com.atlassian.greenhopper.service.sprint.Sprint@1f[id=12,state=ACTIVE,name=Sprint 4,startDate=…,endDate=…]".
 */
export function parseSprintValue(v: unknown): JiraSprint | null {
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const state = String(o.state ?? "").toLowerCase();
    if (typeof o.name !== "string" || !STATES.includes(state as JiraSprint["state"])) return null;
    return { id: Number(o.id) || 0, name: o.name, state: state as JiraSprint["state"], startDate: typeof o.startDate === "string" ? o.startDate : null, endDate: typeof o.endDate === "string" ? o.endDate : null };
  }
  if (typeof v !== "string") return null;
  const inner = v.slice(v.indexOf("[") + 1, v.lastIndexOf("]") > -1 ? v.lastIndexOf("]") : undefined);
  const props: Record<string, string> = {};
  for (const m of Array.from(inner.matchAll(/(\w+)=(.*?)(?=,\w+=|$)/g))) props[m[1]] = m[2];
  const state = (props.state ?? "").toLowerCase();
  if (!props.name || !STATES.includes(state as JiraSprint["state"])) return null;
  const date = (s: string | undefined) => (s && s !== "<null>" ? s : null);
  return { id: Number(props.id) || 0, name: props.name, state: state as JiraSprint["state"], startDate: date(props.startDate), endDate: date(props.endDate) };
}

/** The sprint an issue is in now: its active sprint, else the next one, else the last one it was in. */
export function currentSprint(sprints: JiraSprint[]): JiraSprint | null {
  const active = sprints.find((s) => s.state === "active");
  if (active) return active;
  const future = sprints.filter((s) => s.state === "future");
  if (future.length) return future.sort((a, b) => (a.startDate ?? "9").localeCompare(b.startDate ?? "9"))[0];
  return sprints.length ? sprints[sprints.length - 1] : null;
}

const asNumber = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Jira issues → the rows planJiraImport compares with the WBS, plus every sprint they mention. */
export function issuesToRows(issues: JiraIssue[], fields: { storyPoints: string[]; sprint: string | null }): { rows: JiraRow[]; sprints: JiraSprint[] } {
  const sprintsById = new Map<string, JiraSprint>();
  const rows: JiraRow[] = issues.map((issue) => {
    const f = issue.fields ?? {};
    const status = (f.status ?? {}) as { name?: string; statusCategory?: { name?: string; key?: string } };
    const assignee = f.assignee as { displayName?: string } | null | undefined;
    const sprintValues = fields.sprint && Array.isArray(f[fields.sprint]) ? (f[fields.sprint] as unknown[]) : [];
    const sprints = sprintValues.map(parseSprintValue).filter((s): s is JiraSprint => !!s);
    for (const s of sprints) sprintsById.set(`${s.id}:${s.name}`, s);
    const points = pickStoryPoints(fields.storyPoints.map((id) => asNumber(f[id])));
    const type = f.issuetype as { name?: string; hierarchyLevel?: number } | null | undefined;
    const seconds = asNumber(f.timespent);
    return {
      key: issue.key.trim().toUpperCase(),
      summary: typeof f.summary === "string" ? f.summary : "",
      status: status.name ?? "",
      statusCategory: status.statusCategory?.name ?? status.statusCategory?.key ?? null,
      storyPoints: points,
      // No time logged in Jira = leave the portal's hours alone.
      hours: seconds !== null && seconds > 0 ? seconds / 3600 : null,
      sprint: currentSprint(sprints)?.name ?? null,
      assignee: assignee?.displayName ?? null,
      // Jira Cloud numbers the levels above a story 1 and up, whatever the site calls them.
      epic: isEpicType(type?.name ?? null) || (type?.hierarchyLevel ?? 0) > 0,
    };
  });
  return { rows, sprints: Array.from(sprintsById.values()) };
}

export function jiraFieldList(fields: { storyPoints: string[]; sprint: string | null }): string[] {
  return ["summary", "status", "issuetype", "assignee", "timespent", ...fields.storyPoints, ...(fields.sprint ? [fields.sprint] : [])];
}

/** The issue key in a Jira webhook body, if there is one. */
export function webhookIssueKey(body: unknown): string | null {
  const key = (body as { issue?: { key?: unknown } } | null)?.issue?.key;
  return typeof key === "string" && /^[A-Z][A-Z0-9_]*-\d+$/i.test(key.trim()) ? key.trim().toUpperCase() : null;
}

export type SprintPlan = {
  create: { name: string; startDate: Date; endDate: Date }[];
  redate: { id: string; name: string; startDate: Date; endDate: Date }[];
  /** Jira has started or closed a sprint that the portal hasn't: the PM decides (it freezes the sprint's numbers). */
  mismatches: string[];
};

type PortalSprint = { id: string; name: string; startDate: Date; endDate: Date; startedAt: Date | null; closedAt: Date | null };

const sameDay = (a: Date, b: Date) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);

/**
 * Which Jira sprints to add as portal drafts and which drafts to re-date.
 * Started and closed portal sprints are never changed: starting and closing
 * fixes their planned and earned value, so that stays the PM's step.
 */
export function planSprintSync(jira: JiraSprint[], portal: PortalSprint[]): SprintPlan {
  const byName = new Map(portal.map((s) => [s.name.trim().toLowerCase(), s]));
  const plan: SprintPlan = { create: [], redate: [], mismatches: [] };
  const seen = new Set<string>();
  for (const j of jira) {
    const name = j.name.trim();
    const k = name.toLowerCase();
    if (!name || seen.has(k)) continue;
    seen.add(k);
    const start = j.startDate ? new Date(j.startDate) : null;
    const end = j.endDate ? new Date(j.endDate) : null;
    const valid = start && end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end >= start;
    const p = byName.get(k);
    if (!p) {
      if (j.state !== "closed" && valid) {
        plan.create.push({ name, startDate: start!, endDate: end! });
        // Added as a draft, but Jira already runs it: the PM starts it here.
        if (j.state === "active") plan.mismatches.push(`"${name}" is running in Jira but not started in the portal`);
      }
      continue;
    }
    if (j.state === "active" && !p.startedAt) plan.mismatches.push(`"${name}" is running in Jira but not started in the portal`);
    if (j.state === "closed" && p.startedAt && !p.closedAt) plan.mismatches.push(`"${name}" is closed in Jira but still open in the portal`);
    if (!p.startedAt && !p.closedAt && valid && (!sameDay(p.startDate, start!) || !sameDay(p.endDate, end!))) plan.redate.push({ id: p.id, name: p.name, startDate: start!, endDate: end! });
  }
  return plan;
}
