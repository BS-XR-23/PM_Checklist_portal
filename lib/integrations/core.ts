// Integration settings (Phase 4): the kinds, their per-project settings and
// how they're checked. Pure (no DB) — tested in core.test.ts.

export const INTEGRATION_KINDS = ["JIRA", "MICROSOFT", "PIPELINE"] as const;
export type IntegrationKind = (typeof INTEGRATION_KINDS)[number];

export const KIND_LABELS: Record<IntegrationKind, string> = { JIRA: "Jira", MICROSOFT: "Microsoft 365", PIPELINE: "Release pipeline" };

export type SyncStatus = "SUCCESS" | "PARTIAL" | "FAILED";

// --- Jira ---

export type JiraConfig = {
  deployment: "cloud" | "server";
  baseUrl: string;
  /** Cloud only: the account the API token belongs to. */
  email: string;
  projectKey: string;
  /** Replaces the default `project = KEY` filter when set. */
  jql: string;
  /** Issues with no WBS task are added as tasks. */
  createTasks: boolean;
  /** Jira sprints missing from the portal are added as draft sprints, and draft sprints follow Jira's dates. */
  syncSprints: boolean;
  /** Statuses Jira calls in progress that count as complete here, such as "Dev done". The file import uses them too. */
  doneStatuses: string[];
  /** Field ids found on the first sync (story points and sprint differ per site). */
  fields?: { storyPoints: string[]; sprint: string | null };
};

export const DEFAULT_JIRA_CONFIG: JiraConfig = { deployment: "cloud", baseUrl: "", email: "", projectKey: "", jql: "", createTasks: false, syncSprints: true, doneStatuses: [] };

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Status names from the settings (a list, or "Dev done, Ready for QA"), without blanks or repeats. */
export function readStatuses(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const seen = new Map<string, string>();
  for (const v of list) {
    const name = str(v, 100);
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return Array.from(seen.values()).slice(0, 50);
}

export function readJiraConfig(raw: unknown): JiraConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const f = o.fields as Record<string, unknown> | undefined;
  return {
    deployment: o.deployment === "server" ? "server" : "cloud",
    baseUrl: str(o.baseUrl),
    email: str(o.email, 320),
    projectKey: str(o.projectKey, 50).toUpperCase(),
    jql: str(o.jql, 2000),
    createTasks: o.createTasks === true,
    syncSprints: o.syncSprints !== false,
    doneStatuses: readStatuses(o.doneStatuses),
    ...(f && typeof f === "object"
      ? { fields: { storyPoints: Array.isArray(f.storyPoints) ? f.storyPoints.filter((x): x is string => typeof x === "string") : [], sprint: typeof f.sprint === "string" ? f.sprint : null } }
      : {}),
  };
}

/**
 * The site's address without a trailing slash, or an error. HTTPS only,
 * unless INTEGRATION_ALLOW_HTTP is set for a local test server.
 */
export function normalizeBaseUrl(input: string, allowHttp = false): { url: string } | { error: string } {
  const raw = input.trim().replace(/\/+$/, "");
  if (!raw) return { error: "Enter the Jira site address, for example https://bs23.atlassian.net." };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { error: "That isn't a web address. Use the form https://your-site.atlassian.net." };
  }
  if (u.protocol !== "https:" && !(allowHttp && u.protocol === "http:")) return { error: "The Jira address must start with https://." };
  if (u.username || u.password) return { error: "Leave the user name out of the address; enter it in the email field." };
  if (u.search || u.hash) return { error: "Use the site address only, without ?… or #…." };
  return { url: `${u.origin}${u.pathname.replace(/\/+$/, "")}` };
}

const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,49}$/;

/** What's missing before Jira can sync, in words for the settings page. */
export function jiraConfigProblems(c: JiraConfig, hasToken: boolean): string[] {
  const problems: string[] = [];
  if (!c.baseUrl) problems.push("the Jira site address");
  if (c.deployment === "cloud" && !c.email) problems.push("the email of the account the API token belongs to");
  if (!c.jql && !PROJECT_KEY.test(c.projectKey)) problems.push("the Jira project key (for example PMP)");
  if (!hasToken) problems.push(c.deployment === "cloud" ? "an API token" : "a personal access token");
  return problems;
}

/** The JQL the sync runs: the PM's own filter, or every issue in the project. */
export function jiraJql(c: JiraConfig, issueKey?: string): string {
  const base = c.jql || `project = "${c.projectKey}"`;
  if (issueKey) return `(${base}) AND key = "${issueKey.replace(/"/g, "")}"`;
  return `${base} ORDER BY key ASC`;
}

// --- Microsoft 365 ---

export type MeetingRule = { qmsRef: string; keywords: string[]; label: string };

/** Outlook meetings → the recurring checklist item they're evidence for (matched by its QMS reference). */
export const DEFAULT_MEETING_RULES: MeetingRule[] = [
  { qmsRef: "Q16", keywords: ["backlog refinement", "refinement", "grooming"], label: "Backlog refinement" },
  { qmsRef: "Q19", keywords: ["sprint planning"], label: "Sprint planning" },
  { qmsRef: "Q25", keywords: ["sprint review", "sprint demo", "demo"], label: "Sprint review" },
  { qmsRef: "Q28", keywords: ["retrospective", "retro"], label: "Retrospective" },
  { qmsRef: "Q32", keywords: ["status meeting", "status update", "status review", "steering"], label: "Project status meeting" },
];

export type MicrosoftConfig = {
  teams?: { channelId: string; channelUrl: string; folderUrl: string | null; createdAt: string };
  meetings: { enabled: boolean; mailbox: string; tag: string };
};

export function readMicrosoftConfig(raw: unknown): MicrosoftConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const t = o.teams as Record<string, unknown> | undefined;
  const m = (o.meetings && typeof o.meetings === "object" ? o.meetings : {}) as Record<string, unknown>;
  return {
    ...(t && typeof t.channelId === "string"
      ? { teams: { channelId: t.channelId, channelUrl: str(t.channelUrl, 2000), folderUrl: typeof t.folderUrl === "string" ? t.folderUrl : null, createdAt: str(t.createdAt, 40) } }
      : {}),
    meetings: { enabled: m.enabled === true, mailbox: str(m.mailbox, 320).toLowerCase(), tag: str(m.tag, 100) },
  };
}

/** Teams channel names: at most 50 characters, none of ~ # % & * { } + / \ : < > ? | ' " and no leading underscore or trailing dot. */
export function channelNameFor(projectName: string): string {
  const cleaned = projectName
    .replace(/[~#%&*{}+/\\:<>?|'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^_+/, "")
    .slice(0, 50)
    .replace(/[.\s]+$/, "");
  return cleaned || "Project";
}

/** SharePoint folder names can't hold " * : < > ? / \ | or start/end with a space or dot. */
export function folderNameFor(projectName: string): string {
  const cleaned = projectName.replace(/["*:<>?/\\|#%]/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "").slice(0, 120).trim();
  return cleaned || "Project";
}

const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/[–—_\-|:/\\[\]()]+/g, " ")
    .replace(/[^a-z0-9\u00c0-\u024f\u0980-\u09ff ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Which rule an Outlook meeting matches: its title must name the project
 * (the tag, by default the project name) and one rule's keyword, as in
 * "Sprint review – Acme VR". The first matching rule wins.
 */
export function matchMeeting(subject: string, tag: string, rules: MeetingRule[] = DEFAULT_MEETING_RULES): MeetingRule | null {
  const s = ` ${squash(subject)} `;
  const t = squash(tag);
  if (!t || !s.includes(` ${t} `)) return null;
  const withoutTag = s.replace(` ${t} `, " ");
  for (const rule of rules) {
    if (rule.keywords.some((k) => withoutTag.includes(` ${squash(k)} `))) return rule;
  }
  return null;
}

// --- Release pipeline ---

export type PipelineConfig = { tokenHint: string | null; tokenCreatedAt: string | null };

export function readPipelineConfig(raw: unknown): PipelineConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { tokenHint: typeof o.tokenHint === "string" ? o.tokenHint : null, tokenCreatedAt: typeof o.tokenCreatedAt === "string" ? o.tokenCreatedAt : null };
}

/** The last characters of a token, so people can tell which one a pipeline has. */
export function tokenHint(token: string): string {
  return `…${token.slice(-4)}`;
}
