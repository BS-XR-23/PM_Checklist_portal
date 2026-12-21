import { describe, it, expect } from "vitest";
import {
  currentSprint,
  issuesToRows,
  jiraFieldList,
  jiraGet,
  parseSprintValue,
  pickJiraFields,
  planSprintSync,
  probeJiraIssues,
  searchJiraIssues,
  webhookIssueKey,
  type JiraConnection,
} from "./jira-api";
import { readJiraConfig } from "./core";
import { planJiraImport } from "@/lib/jira-import";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function conn(deployment: "cloud" | "server", handler: (url: URL, init?: RequestInit) => Response): { c: JiraConnection; calls: { url: URL; auth: string }[] } {
  const calls: { url: URL; auth: string }[] = [];
  return {
    calls,
    c: {
      config: readJiraConfig({ deployment, baseUrl: "https://bs23.atlassian.net", email: "pm@bs23.test", projectKey: "PMP" }),
      token: "tok",
      fetch: async (u, init) => {
        const url = new URL(u);
        calls.push({ url, auth: String((init?.headers as Record<string, string>).Authorization) });
        return handler(url, init);
      },
    },
  };
}

// A Cloud issue as /rest/api/3/search/jql returns it.
const cloudIssue = (key: string, extra: Record<string, unknown> = {}) => ({
  key,
  fields: {
    summary: `Story ${key}`,
    status: { name: "In Review", statusCategory: { key: "indeterminate", name: "In Progress" } },
    assignee: { displayName: "Rafi Ahmed" },
    timespent: 5400,
    customfield_10016: 3,
    customfield_10020: [
      { id: 7, name: "Sprint 3", state: "closed", startDate: "2026-11-01T03:00:00.000Z", endDate: "2026-11-14T03:00:00.000Z" },
      { id: 8, name: "Sprint 4", state: "active", startDate: "2026-11-15T03:00:00.000Z", endDate: "2026-11-28T03:00:00.000Z" },
    ],
    ...extra,
  },
});

describe("pickJiraFields", () => {
  it("finds story points and sprint fields by name and type", () => {
    expect(
      pickJiraFields([
        { id: "summary", name: "Summary" },
        { id: "customfield_10016", name: "Story point estimate" },
        { id: "customfield_10028", name: "Story Points" },
        { id: "customfield_10020", name: "Sprint", schema: { custom: "com.pyxis.greenhopper.jira:gh-sprint" } },
      ])
    ).toEqual({ storyPoints: ["customfield_10028", "customfield_10016"], sprint: "customfield_10020" });
    expect(pickJiraFields([])).toEqual({ storyPoints: [], sprint: null });
  });
});

describe("parseSprintValue", () => {
  it("reads Cloud objects and Server strings", () => {
    expect(parseSprintValue({ id: 8, name: "Sprint 4", state: "active", startDate: "2026-11-15T03:00:00.000Z", endDate: "2026-11-28T03:00:00.000Z" })).toEqual({
      id: 8,
      name: "Sprint 4",
      state: "active",
      startDate: "2026-11-15T03:00:00.000Z",
      endDate: "2026-11-28T03:00:00.000Z",
    });
    expect(
      parseSprintValue("com.atlassian.greenhopper.service.sprint.Sprint@1f2a[id=12,rapidViewId=3,state=FUTURE,name=Sprint 5, polish,startDate=<null>,endDate=<null>,completeDate=<null>,sequence=12,goal=]")
    ).toEqual({ id: 12, name: "Sprint 5, polish", state: "future", startDate: null, endDate: null });
    expect(parseSprintValue({ name: "X", state: "weird" })).toBeNull();
    expect(parseSprintValue(42)).toBeNull();
  });
  it("picks the sprint an issue is in now", () => {
    const s = (name: string, state: "active" | "future" | "closed", startDate: string | null = null) => ({ id: 0, name, state, startDate, endDate: null });
    expect(currentSprint([s("S1", "closed"), s("S2", "active"), s("S3", "future")])?.name).toBe("S2");
    expect(currentSprint([s("S1", "closed"), s("S4", "future", "2026-12-20"), s("S3", "future", "2026-12-06")])?.name).toBe("S3");
    expect(currentSprint([s("S1", "closed"), s("S2", "closed")])?.name).toBe("S2");
    expect(currentSprint([])).toBeNull();
  });
});

describe("issuesToRows", () => {
  const fields = { storyPoints: ["customfield_10028", "customfield_10016"], sprint: "customfield_10020" };
  it("gives the same rows as the CSV import", () => {
    const { rows, sprints } = issuesToRows([cloudIssue("pmp-1"), cloudIssue("PMP-2", { timespent: null, customfield_10028: 5, assignee: null, status: { name: "Done", statusCategory: { key: "done", name: "Done" } } })], fields);
    expect(rows[0]).toEqual({ key: "PMP-1", summary: "Story pmp-1", status: "In Review", statusCategory: "In Progress", storyPoints: 3, hours: 1.5, sprint: "Sprint 4", assignee: "Rafi Ahmed", epic: false });
    expect(rows[1]).toMatchObject({ key: "PMP-2", storyPoints: 5, hours: null, assignee: null, statusCategory: "Done" });
    expect(sprints.map((s) => s.name).sort()).toEqual(["Sprint 3", "Sprint 4"]);
  });
  it("knows an epic by its type or its level, whatever the site calls it", () => {
    const { rows } = issuesToRows(
      [cloudIssue("PMP-1", { issuetype: { name: "Epic", hierarchyLevel: 1 } }), cloudIssue("PMP-2", { issuetype: { name: "Feature", hierarchyLevel: 1 } }), cloudIssue("PMP-3", { issuetype: { name: "Task", hierarchyLevel: 0 } }), cloudIssue("PMP-4", { issuetype: { name: "Sub-task", hierarchyLevel: -1 } })],
      fields
    );
    expect(rows.map((r) => r.epic)).toEqual([true, true, false, false]);
  });
  it("feeds planJiraImport", () => {
    const { rows } = issuesToRows([cloudIssue("PMP-1")], fields);
    const plan = planJiraImport(
      rows,
      [{ id: "t1", wbsNumber: "PMP-1", title: "Login", storyPoints: 2, pctComplete: 0, actualHours: 0, sprintId: null, personId: null }],
      [{ id: "s4", name: "Sprint 4", closed: false }],
      [{ id: "p1", name: "Rafi Ahmed" }]
    );
    expect(plan.updates[0].set).toEqual({ storyPoints: 3, sprintId: "s4", personId: "p1", pctComplete: 0.5, actualHours: 1.5 });
  });
  it("asks Jira only for the fields it uses", () => {
    expect(jiraFieldList(fields)).toEqual(["summary", "status", "issuetype", "assignee", "timespent", "customfield_10028", "customfield_10016", "customfield_10020"]);
  });
});

describe("searchJiraIssues", () => {
  it("pages Cloud results with page tokens and Basic auth", async () => {
    const { c, calls } = conn("cloud", (url) => {
      expect(url.pathname).toBe("/rest/api/3/search/jql");
      const tokenParam = url.searchParams.get("nextPageToken");
      if (!tokenParam) return json({ issues: [cloudIssue("PMP-1"), cloudIssue("PMP-2")], nextPageToken: "p2", isLast: false });
      return json({ issues: [cloudIssue("PMP-3")], isLast: true });
    });
    const r = await searchJiraIssues(c, 'project = "PMP"', ["summary"]);
    expect(r.issues.map((i) => i.key)).toEqual(["PMP-1", "PMP-2", "PMP-3"]);
    expect(r.truncated).toBe(false);
    expect(calls[0].auth).toBe(`Basic ${Buffer.from("pm@bs23.test:tok").toString("base64")}`);
    expect(calls[0].url.searchParams.get("jql")).toBe('project = "PMP"');
    expect(calls[1].url.searchParams.get("nextPageToken")).toBe("p2");
  });
  it("pages Server results with startAt and a bearer token", async () => {
    const { c, calls } = conn("server", (url) => {
      expect(url.pathname).toBe("/rest/api/2/search");
      const start = Number(url.searchParams.get("startAt"));
      return json({ startAt: start, total: 3, issues: start === 0 ? [cloudIssue("PMP-1"), cloudIssue("PMP-2")] : [cloudIssue("PMP-3")] });
    });
    const r = await searchJiraIssues(c, "x", ["summary"]);
    expect(r.issues).toHaveLength(3);
    expect(calls.map((x) => x.url.searchParams.get("startAt"))).toEqual(["0", "2"]);
    expect(calls[0].auth).toBe("Bearer tok");
  });
  it("probes one page for the connection test", async () => {
    const { c } = conn("cloud", () => json({ issues: [cloudIssue("PMP-9")], nextPageToken: "n", isLast: false }));
    expect(await probeJiraIssues(c, "x")).toEqual({ count: 1, more: true, firstKey: "PMP-9" });
  });
});

describe("jiraGet errors", () => {
  it("explains refused credentials, bad JQL and unreachable sites", async () => {
    await expect(jiraGet(conn("cloud", () => json({}, 401)).c, "/rest/api/2/myself")).rejects.toThrow(/refused the credentials \(401\)\. Check the email and API token/);
    await expect(jiraGet(conn("server", () => json({}, 401)).c, "/rest/api/2/myself")).rejects.toThrow(/personal access token/);
    await expect(jiraGet(conn("cloud", () => json({ errorMessages: ["The value 'NOPE' does not exist for the field 'project'."] }, 400)).c, "/x")).rejects.toThrow(/NOPE/);
    await expect(jiraGet(conn("cloud", () => json({}, 404)).c, "/x")).rejects.toThrow(/Cloud or Server/);
    const down: JiraConnection = { ...conn("cloud", () => json({})).c, fetch: async () => Promise.reject(new Error("ENOTFOUND")) };
    await expect(jiraGet(down, "/x")).rejects.toThrow(/Couldn't reach Jira at https:\/\/bs23\.atlassian\.net: ENOTFOUND/);
  });
});

describe("planSprintSync", () => {
  const d = (s: string) => new Date(s);
  const portal = [
    { id: "a", name: "Sprint 3", startDate: d("2026-11-01"), endDate: d("2026-11-14"), startedAt: d("2026-11-01"), closedAt: null },
    { id: "b", name: "Sprint 4", startDate: d("2026-11-15"), endDate: d("2026-11-27"), startedAt: null, closedAt: null },
  ];
  it("adds missing sprints as drafts, re-dates drafts, and only reports state changes", () => {
    const plan = planSprintSync(
      [
        { id: 7, name: "Sprint 3", state: "closed", startDate: "2026-11-01T00:00:00Z", endDate: "2026-11-14T00:00:00Z" },
        { id: 8, name: "sprint 4", state: "active", startDate: "2026-11-15T00:00:00Z", endDate: "2026-11-28T00:00:00Z" },
        { id: 9, name: "Sprint 5", state: "future", startDate: "2026-11-29T00:00:00Z", endDate: "2026-12-12T00:00:00Z" },
        { id: 10, name: "Sprint 6", state: "future", startDate: null, endDate: null },
        { id: 2, name: "Sprint 1", state: "closed", startDate: "2026-10-01T00:00:00Z", endDate: "2026-10-14T00:00:00Z" },
      ],
      portal
    );
    expect(planSprintSync([{ id: 11, name: "Sprint 7", state: "active", startDate: "2026-12-01T00:00:00Z", endDate: "2026-12-14T00:00:00Z" }], portal)).toEqual({
      create: [{ name: "Sprint 7", startDate: d("2026-12-01T00:00:00Z"), endDate: d("2026-12-14T00:00:00Z") }],
      redate: [],
      mismatches: ['"Sprint 7" is running in Jira but not started in the portal'],
    });
    expect(plan.create.map((c) => c.name)).toEqual(["Sprint 5"]);
    expect(plan.redate).toEqual([{ id: "b", name: "Sprint 4", startDate: d("2026-11-15T00:00:00Z"), endDate: d("2026-11-28T00:00:00Z") }]);
    expect(plan.mismatches).toEqual(['"Sprint 3" is closed in Jira but still open in the portal', '"sprint 4" is running in Jira but not started in the portal']);
  });
});

describe("webhookIssueKey", () => {
  it("reads the issue key from a webhook body", () => {
    expect(webhookIssueKey({ webhookEvent: "jira:issue_updated", issue: { key: "pmp-12" } })).toBe("PMP-12");
    expect(webhookIssueKey({ issue: { key: "not a key" } })).toBeNull();
    expect(webhookIssueKey(null)).toBeNull();
  });
});
