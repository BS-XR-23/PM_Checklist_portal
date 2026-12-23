import { describe, it, expect } from "vitest";
import { deploymentStatusFor, parseReleaseEvent, releaseChanges, releaseTypeFor } from "./pipeline-core";
import { allowedDomains, decideMicrosoftSignIn, profileEmail } from "./microsoft-auth-core";

describe("releaseTypeFor", () => {
  it("uses the explicit type, else the environment", () => {
    expect(releaseTypeFor("hotfix", "production")).toBe("HOTFIX");
    expect(releaseTypeFor(null, "Production")).toBe("PRODUCTION");
    expect(releaseTypeFor(null, "prod-eu")).toBe("PRODUCTION");
    expect(releaseTypeFor(null, "pre-prod")).toBe("STAGING");
    expect(releaseTypeFor(null, "staging")).toBe("STAGING");
    expect(releaseTypeFor(null, "UAT")).toBe("UAT");
    expect(releaseTypeFor(null, "qa")).toBe("QA");
    expect(releaseTypeFor(null, "test-1")).toBe("QA");
    expect(releaseTypeFor(null, "dev")).toBe("DEVELOPMENT");
    expect(releaseTypeFor(null, "sandbox")).toBe("INTERNAL");
    expect(releaseTypeFor(null, null)).toBeNull();
  });
});

describe("deploymentStatusFor", () => {
  it("maps CI words to deployment statuses", () => {
    expect(deploymentStatusFor("success")).toBe("Deployed");
    expect(deploymentStatusFor("Succeeded")).toBe("Deployed");
    expect(deploymentStatusFor("in_progress")).toBe("In Progress");
    expect(deploymentStatusFor("failure")).toBe("Failed");
    expect(deploymentStatusFor("cancelled")).toBe("Failed");
    expect(deploymentStatusFor("rolled_back")).toBe("Rolled Back");
    expect(deploymentStatusFor("maybe")).toBeNull();
    expect(deploymentStatusFor(null)).toBeNull();
  });
});

describe("parseReleaseEvent", () => {
  it("accepts a GitHub Actions style payload", () => {
    const r = parseReleaseEvent({ version: "v1.4.0", environment: "production", status: "success", build: 512, commit: "abc123", url: "https://github.com/x/y/actions/runs/1" });
    expect(r).toEqual({
      event: {
        version: "v1.4.0",
        name: null,
        environment: "production",
        type: "PRODUCTION",
        deploymentStatus: "Deployed",
        buildNumber: "512",
        notes: "Commit abc123\nPipeline run: https://github.com/x/y/actions/runs/1",
        date: null,
      },
    });
  });
  it("explains what's wrong", () => {
    expect(parseReleaseEvent(null)).toEqual({ error: "Send a JSON object." });
    expect(parseReleaseEvent([])).toEqual({ error: "Send a JSON object." });
    expect(parseReleaseEvent({})).toHaveProperty("error", expect.stringContaining("`version` is required"));
    expect(parseReleaseEvent({ version: "1", status: "maybe" })).toHaveProperty("error", expect.stringContaining('Unknown status "maybe"'));
    expect(parseReleaseEvent({ version: "1", type: "nightly" })).toHaveProperty("error", expect.stringContaining('Unknown type "nightly"'));
    expect(parseReleaseEvent({ version: "1", date: "soon" })).toHaveProperty("error", expect.stringContaining("ISO date"));
  });
});

describe("releaseChanges", () => {
  const now = new Date("2026-12-10T10:00:00Z");
  const ev = (o: Record<string, unknown>) => {
    const r = parseReleaseEvent({ version: "1.4.0", ...o });
    if ("error" in r) throw new Error(r.error);
    return r.event;
  };
  it("fills defaults for a new release", () => {
    expect(releaseChanges(ev({ status: "started", environment: "staging" }), null, now)).toEqual({
      name: "Release 1.4.0",
      type: "STAGING",
      environment: "staging",
      deploymentStatus: "In Progress",
      buildNumber: null,
      releaseNotes: null,
      releaseDate: null,
    });
    expect(releaseChanges(ev({ status: "succeeded" }), null, now)).toMatchObject({ deploymentStatus: "Deployed", releaseDate: now, type: "INTERNAL" });
  });
  it("changes only what the event says on an existing release, and dates the first deploy", () => {
    const existing = { name: "Launch", type: "PRODUCTION" as const, environment: "production", deploymentStatus: "In Progress", buildNumber: "511", releaseDate: null, releaseNotes: "PM notes" };
    expect(releaseChanges(ev({ status: "succeeded", build: "512", notes: "Built by CI" }), existing, now)).toEqual({ deploymentStatus: "Deployed", buildNumber: "512", releaseNotes: "PM notes\n\nBuilt by CI", releaseDate: now });
    const deployed = { ...existing, deploymentStatus: "Deployed", buildNumber: "512", releaseDate: new Date("2026-12-09"), releaseNotes: "PM notes\n\nBuilt by CI" };
    expect(releaseChanges(ev({ status: "succeeded", build: "512", notes: "Built by CI" }), deployed, now)).toEqual({});
    expect(releaseChanges(ev({ status: "rolled_back" }), deployed, now)).toEqual({ deploymentStatus: "Rolled Back" });
  });
});

describe("Microsoft sign-in", () => {
  const settings = { tenantId: "tid-bs23", domains: ["brainstation-23.com"], defaultRole: undefined };
  const profile = { oid: "oid-1", tid: "tid-bs23", email: "rina@brainstation-23.com", name: "Rina Das" };
  it("reads the email from the token claims", () => {
    expect(profileEmail({ email: "A@B.com" })).toBe("a@b.com");
    expect(profileEmail({ preferred_username: "rina@brainstation-23.com" })).toBe("rina@brainstation-23.com");
    expect(profileEmail({ preferred_username: "not-an-email" })).toBeNull();
    expect(allowedDomains(" @brainstation-23.com, bs23.io ,")).toEqual(["brainstation-23.com", "bs23.io"]);
  });
  it("creates a Guest account on first sign-in (or PM when configured)", () => {
    expect(decideMicrosoftSignIn(profile, null, settings)).toEqual({ action: "create", email: "rina@brainstation-23.com", name: "Rina Das", level: "GUEST", presalesAccess: false, role: "LIMITED" });
    expect(decideMicrosoftSignIn({ ...profile, name: null }, null, { ...settings, defaultRole: "pm" })).toEqual({ action: "create", email: "rina@brainstation-23.com", name: "rina", level: "PROJECT_USER", presalesAccess: true, role: "PM" });
    expect(decideMicrosoftSignIn(profile, null, { ...settings, defaultRole: "ADMIN" })).toMatchObject({ level: "GUEST", role: "LIMITED" });
    expect(decideMicrosoftSignIn(profile, null, { ...settings, defaultRole: "Project user" })).toMatchObject({ level: "PROJECT_USER", presalesAccess: false, role: "TEAM_MEMBER" });
    expect(decideMicrosoftSignIn(profile, null, { ...settings, defaultRole: "team_member" })).toMatchObject({ level: "PROJECT_USER", role: "TEAM_MEMBER" });
  });
  it("links an existing account by email, once", () => {
    expect(decideMicrosoftSignIn(profile, { id: "u1", isActive: true, microsoftOid: null, role: "PM" }, settings)).toEqual({ action: "link", userId: "u1", setOid: true });
    expect(decideMicrosoftSignIn(profile, { id: "u1", isActive: true, microsoftOid: "oid-1", role: "PM" }, settings)).toEqual({ action: "link", userId: "u1", setOid: false });
  });
  it("refuses other tenants, other domains, deactivated, client and re-linked accounts", () => {
    expect(decideMicrosoftSignIn({ ...profile, tid: "other" }, null, settings)).toMatchObject({ action: "refuse" });
    expect(decideMicrosoftSignIn({ ...profile, email: "x@gmail.com" }, null, settings)).toMatchObject({ action: "refuse" });
    expect(decideMicrosoftSignIn(profile, { id: "u1", isActive: false, microsoftOid: null, role: "PM" }, settings)).toMatchObject({ action: "refuse" });
    expect(decideMicrosoftSignIn(profile, { id: "u1", isActive: true, microsoftOid: null, role: "CLIENT" }, settings)).toMatchObject({ action: "refuse" });
    expect(decideMicrosoftSignIn(profile, { id: "u1", isActive: true, microsoftOid: "oid-2", role: "PM" }, settings)).toMatchObject({ action: "refuse" });
    expect(decideMicrosoftSignIn({ ...profile, email: null }, null, settings)).toMatchObject({ action: "refuse" });
  });
});
