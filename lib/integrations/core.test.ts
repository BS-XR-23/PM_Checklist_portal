import { describe, it, expect } from "vitest";
import { channelNameFor, folderNameFor, jiraConfigProblems, jiraJql, matchMeeting, normalizeBaseUrl, readJiraConfig, readMicrosoftConfig, tokenHint } from "./core";
import { decryptSecret, encryptSecret, hashToken, newToken } from "./secrets";
import { createHash } from "crypto";

describe("normalizeBaseUrl", () => {
  it("keeps the origin and any context path, without a trailing slash", () => {
    expect(normalizeBaseUrl("https://bs23.atlassian.net/")).toEqual({ url: "https://bs23.atlassian.net" });
    expect(normalizeBaseUrl(" https://jira.bs23.local/jira// ")).toEqual({ url: "https://jira.bs23.local/jira" });
  });
  it("refuses http (unless allowed for a local test), credentials and queries", () => {
    expect(normalizeBaseUrl("http://jira.local")).toHaveProperty("error");
    expect(normalizeBaseUrl("http://127.0.0.1:4010", true)).toEqual({ url: "http://127.0.0.1:4010" });
    expect(normalizeBaseUrl("https://me:pw@x.atlassian.net")).toHaveProperty("error");
    expect(normalizeBaseUrl("https://x.atlassian.net/?a=1")).toHaveProperty("error");
    expect(normalizeBaseUrl("not a url")).toHaveProperty("error");
    expect(normalizeBaseUrl("")).toHaveProperty("error");
  });
});

describe("Jira settings", () => {
  it("reads stored settings defensively", () => {
    const c = readJiraConfig({ deployment: "weird", projectKey: " pmp ", syncSprints: undefined, fields: { storyPoints: ["customfield_10016", 3], sprint: "customfield_10020" } });
    expect(c.deployment).toBe("cloud");
    expect(c.projectKey).toBe("PMP");
    expect(c.syncSprints).toBe(true);
    expect(c.createTasks).toBe(false);
    expect(c.fields).toEqual({ storyPoints: ["customfield_10016"], sprint: "customfield_10020" });
    expect(readJiraConfig(null).baseUrl).toBe("");
  });
  it("says what's missing", () => {
    const c = readJiraConfig({ deployment: "cloud", baseUrl: "https://x.atlassian.net", projectKey: "PMP" });
    expect(jiraConfigProblems(c, true)).toEqual(["the email of the account the API token belongs to"]);
    expect(jiraConfigProblems({ ...c, deployment: "server" }, false)).toEqual(["a personal access token"]);
    expect(jiraConfigProblems({ ...c, projectKey: "1bad", email: "a@b.c" }, true)).toEqual(["the Jira project key (for example PMP)"]);
    expect(jiraConfigProblems({ ...c, projectKey: "", jql: "project = X", email: "a@b.c" }, true)).toEqual([]);
  });
  it("builds the JQL, for the project or one issue", () => {
    const c = readJiraConfig({ projectKey: "PMP" });
    expect(jiraJql(c)).toBe('project = "PMP" ORDER BY key ASC');
    expect(jiraJql(c, "PMP-7")).toBe('(project = "PMP") AND key = "PMP-7"');
    expect(jiraJql({ ...c, jql: "project = PMP AND type = Story" }, 'PMP-"1')).toBe('(project = PMP AND type = Story) AND key = "PMP-1"');
  });
});

describe("Microsoft settings and names", () => {
  it("reads meeting settings", () => {
    expect(readMicrosoftConfig({ meetings: { enabled: true, mailbox: " PM@BS23.COM ", tag: "Acme" } }).meetings).toEqual({ enabled: true, mailbox: "pm@bs23.com", tag: "Acme" });
    expect(readMicrosoftConfig(undefined)).toEqual({ meetings: { enabled: false, mailbox: "", tag: "" } });
  });
  it("makes valid Teams channel and SharePoint folder names", () => {
    expect(channelNameFor("Acme: VR / AR #2?")).toBe("Acme VR AR 2");
    expect(channelNameFor("_Hidden.")).toBe("Hidden");
    expect(channelNameFor("x".repeat(80))).toHaveLength(50);
    expect(channelNameFor("???")).toBe("Project");
    expect(folderNameFor('Acme "VR" <beta>')).toBe("Acme VR beta");
  });
});

describe("matchMeeting", () => {
  it("needs the project name and a ceremony in the title", () => {
    expect(matchMeeting("Sprint review – Acme VR", "Acme VR")?.qmsRef).toBe("Q25");
    expect(matchMeeting("Acme VR | Sprint Planning (S4)", "Acme VR")?.qmsRef).toBe("Q19");
    expect(matchMeeting("Acme VR backlog grooming", "acme vr")?.qmsRef).toBe("Q16");
    expect(matchMeeting("Retro: Acme VR", "Acme VR")?.qmsRef).toBe("Q28");
    expect(matchMeeting("Acme VR monthly status meeting", "Acme VR")?.qmsRef).toBe("Q32");
  });
  it("ignores other projects, partial words and plain meetings", () => {
    expect(matchMeeting("Sprint review – Other", "Acme VR")).toBeNull();
    expect(matchMeeting("Sprint review – Acme VRX", "Acme VR")).toBeNull();
    expect(matchMeeting("Acme VR lunch", "Acme VR")).toBeNull();
    expect(matchMeeting("Retroactive billing – Acme VR", "Acme VR")).toBeNull();
    expect(matchMeeting("Sprint review", "")).toBeNull();
  });
  it("doesn't count a ceremony word that's part of the project name", () => {
    expect(matchMeeting("Demo Hub kickoff", "Demo Hub")).toBeNull();
    expect(matchMeeting("Demo Hub sprint demo", "Demo Hub")?.qmsRef).toBe("Q25");
  });
});

describe("secrets", () => {
  const key = createHash("sha256").update("test").digest();
  it("round-trips and refuses a wrong key or a damaged value", () => {
    const enc = encryptSecret("ATATT-secret", key);
    expect(enc.startsWith("v1:")).toBe(true);
    expect(enc).not.toContain("ATATT");
    expect(decryptSecret(enc, key)).toBe("ATATT-secret");
    expect(decryptSecret(enc, createHash("sha256").update("other").digest())).toBeNull();
    expect(decryptSecret(enc.slice(0, -4) + "AAAA", key)).toBeNull();
    expect(decryptSecret(null, key)).toBeNull();
    expect(encryptSecret("same", key)).not.toBe(encryptSecret("same", key));
  });
  it("makes tokens that are only kept as a hash", () => {
    const { token, hash } = newToken("pmp");
    expect(token).toMatch(/^pmp_[A-Za-z0-9_-]{32}$/);
    expect(hash).toBe(hashToken(` ${token} `));
    expect(hash).toHaveLength(64);
    expect(tokenHint(token)).toBe(`…${token.slice(-4)}`);
  });
});
