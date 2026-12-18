import { afterEach, describe, expect, it, vi } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { errorTrackingDsn, errorTrackingHost, redact, scrubBreadcrumb, scrubEvent, sentryOptions, stripQuery, testErrorResult } from "./error-tracking-core";

// Not real secrets. URLs and headers are put together in the tests so secret scanners
// don't read the fixtures as credentials.
const FAKE_PASSWORD = "not-a-password";
const FAKE_TOKEN = "not-a-real-token";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("redact", () => {
  it("masks email addresses", () => {
    expect(redact("User Jane.Doe+pm@brainstation-23.com already exists")).toBe("User [email] already exists");
    expect(redact("a@b.co and c.d@e.org.bd")).toBe("[email] and [email]");
  });
  it("masks passwords in connection strings", () => {
    expect(redact(`can't reach postgresql://user:${FAKE_PASSWORD}@db.example.com:5432/postgres`)).toBe(
      "can't reach postgresql://[redacted]@db.example.com:5432/postgres",
    );
  });
  it("masks bearer tokens", () => {
    expect(redact(`Authorization: Bearer ${FAKE_TOKEN}`)).toBe("Authorization: Bearer [redacted]");
  });
  it("leaves ordinary text alone", () => {
    expect(redact("Sprint 4 (week 12) failed at step 3")).toBe("Sprint 4 (week 12) failed at step 3");
  });
});

describe("stripQuery", () => {
  it("drops the query string and fragment", () => {
    expect(stripQuery("https://portal/reset?token=abc&email=x@y.z")).toBe("https://portal/reset");
    expect(stripQuery("/projects/p1#risks")).toBe("/projects/p1");
    expect(stripQuery("/projects/p1")).toBe("/projects/p1");
  });
});

describe("scrubEvent", () => {
  const event = (): ErrorEvent => ({
    type: undefined,
    message: "Login failed for ann@bs23.com",
    request: {
      method: "POST",
      url: "https://portal.example/api/projects/p1/files?download=1&token=t",
      cookies: { "next-auth.session-token": "secret" },
      headers: { cookie: "next-auth.session-token=secret", "user-agent": "Chrome" },
      data: { password: "hunter2" },
      query_string: "token=t",
    },
    user: { id: "u1", email: "ann@bs23.com", ip_address: "10.0.0.5", username: "ann" },
    exception: { values: [{ type: "Error", value: "Couldn't email bob@bs23.com" }, { type: "Error" }] },
    extra: { arguments: ["sync failed for", { owner: "carol@bs23.com", nested: { url: `postgres://u:${FAKE_PASSWORD}@h/db` } }] },
    breadcrumbs: [
      { category: "navigation", data: { from: "/login?callbackUrl=%2Fx", to: "/projects?tab=1" } },
      { category: "console", message: "saving dave@bs23.com" },
    ],
  });

  it("keeps only the method and path of the request", () => {
    expect(scrubEvent(event()).request).toEqual({ method: "POST", url: "https://portal.example/api/projects/p1/files" });
  });
  it("keeps only the user's id", () => {
    expect(scrubEvent(event()).user).toEqual({ id: "u1" });
    expect(scrubEvent({ ...event(), user: { email: "x@y.z" } }).user).toBeUndefined();
  });
  it("masks emails and passwords in messages, exceptions, extra data and breadcrumbs", () => {
    const out = JSON.stringify(scrubEvent(event()));
    expect(out).not.toMatch(/@bs23\.com|secret|hunter2|not-a-password|token=|callbackUrl|10\.0\.0\.5/);
    const e = scrubEvent(event());
    expect(e.message).toBe("Login failed for [email]");
    expect(e.exception?.values?.[0].value).toBe("Couldn't email [email]");
    expect(e.breadcrumbs?.[0].data).toEqual({ from: "/login", to: "/projects" });
  });
  it("doesn't change the event it was given", () => {
    const original = event();
    scrubEvent(original);
    expect(original.request?.cookies).toBeDefined();
  });
});

describe("scrubBreadcrumb", () => {
  it("strips the query from fetch urls", () => {
    expect(scrubBreadcrumb({ category: "fetch", data: { url: "/api/x?email=a@b.co", method: "GET" } })?.data).toEqual({ url: "/api/x", method: "GET" });
  });
});

describe("settings", () => {
  it("is off without a DSN", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    expect(errorTrackingDsn()).toBeUndefined();
    expect(errorTrackingHost()).toBeNull();
    expect(sentryOptions().enabled).toBe(false);
  });
  it("is on with a DSN, and shows the host without the key", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", " https://abc123@glitchtip.bs23.local/4 ");
    expect(errorTrackingHost()).toBe("glitchtip.bs23.local");
    const o = sentryOptions();
    expect(o.enabled).toBe(true);
    expect(o.dsn).toBe("https://abc123@glitchtip.bs23.local/4");
    expect("tracesSampleRate" in o).toBe(false);
    expect(o.sendDefaultPii).toBe(false);
  });
  it("shows no host for a malformed DSN", () => {
    expect(errorTrackingHost("not a dsn")).toBeNull();
  });
});

describe("testErrorResult", () => {
  it("is ok only when the tracker accepted the event", () => {
    expect(testErrorResult("abcdef1234", 200)).toEqual({ ok: true, message: "Sent. Look for event abcdef12 in the error tracker." });
    expect(testErrorResult("x", 401).ok).toBe(false);
    expect(testErrorResult("x", 401).message).toMatch(/key and project/);
    expect(testErrorResult("x", 429).message).toMatch(/HTTP 429/);
    expect(testErrorResult("x", undefined).ok).toBe(false);
    expect(testErrorResult("x", null).message).toMatch(/No answer/);
  });
});
