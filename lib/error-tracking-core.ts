// Error tracking settings shared by the server, edge and browser set-ups
// (sentry.*.config.ts). Works with Sentry or a self-hosted GlitchTip: both
// take the Sentry SDK, and the DSN decides where errors go. Off unless
// NEXT_PUBLIC_SENTRY_DSN is set when the app is built.
//
// Privacy: no cookies, headers, request bodies, query strings or IP
// addresses are sent; email addresses and database passwords in messages are
// masked. No names or email addresses of signed-in people are attached.

import type { Breadcrumb, ErrorEvent, Event, EventHint } from "@sentry/nextjs";
import { userMessage } from "@/lib/user-error";

/** The DSN, or undefined when error tracking is off. Next fills this in at build time. */
export function errorTrackingDsn(): string | undefined {
  return process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || undefined;
}

/** Where errors go, for Settings → Jobs & Email: the DSN's host, without the key. */
export function errorTrackingHost(dsn: string | undefined = errorTrackingDsn()): string | null {
  if (!dsn) return null;
  try {
    return new URL(dsn).host || null;
  } catch {
    return null;
  }
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
const URL_PASSWORD = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi;
const BEARER = /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g;

/** Masks email addresses, user:password@ in URLs and bearer tokens. */
export function redact(text: string): string {
  return text.replace(URL_PASSWORD, "$1[redacted]@").replace(EMAIL, "[email]").replace(BEARER, "$1[redacted]");
}

/** The URL without its query string or fragment (sign-in and reset links carry tokens there). */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** redact() on every string inside a value, a few levels deep. */
function redactDeep(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redact(value);
  if (depth >= 5 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v, depth + 1);
  return out;
}

const URL_KEYS = ["url", "from", "to"] as const;

/** Applied to every breadcrumb: masks its message and drops query strings. */
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  const out: Breadcrumb = { ...crumb };
  if (out.message) out.message = redact(out.message);
  if (out.data) {
    const data = redactDeep(out.data) as Record<string, unknown>;
    for (const key of URL_KEYS) if (typeof data[key] === "string") data[key] = stripQuery(data[key] as string);
    out.data = data;
  }
  return out;
}

/** Applied to every event before it leaves the server or browser. */
export function scrubEvent<T extends Event | ErrorEvent>(event: T): T {
  const out: T = { ...event };
  if (out.request) {
    // Method and path only: no cookies, headers, body or query string.
    out.request = {
      method: out.request.method,
      url: out.request.url ? stripQuery(out.request.url) : undefined,
    };
  }
  if (out.user) out.user = out.user.id !== undefined ? { id: out.user.id } : undefined;
  if (out.message) out.message = redact(out.message);
  if (out.logentry?.message) out.logentry = { ...out.logentry, message: redact(out.logentry.message) };
  if (out.exception?.values) {
    out.exception = {
      ...out.exception,
      values: out.exception.values.map((v) => (v.value ? { ...v, value: redact(v.value) } : v)),
    };
  }
  if (out.extra) out.extra = redactDeep(out.extra) as T["extra"];
  if (out.breadcrumbs) {
    out.breadcrumbs = out.breadcrumbs.map(scrubBreadcrumb).filter((b): b is Breadcrumb => b !== null);
  }
  return out;
}

/** Options for Sentry.init, the same for every runtime. */
export function sentryOptions() {
  return {
    dsn: errorTrackingDsn(),
    enabled: Boolean(errorTrackingDsn()),
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    release: process.env.BUILD_COMMIT && process.env.BUILD_COMMIT !== "unknown" ? process.env.BUILD_COMMIT : undefined,
    // Errors only: no performance tracing (tracesSampleRate stays unset; even 0
    // switches tracing on) and no session replay.
    sendDefaultPii: false,
    // No reports about dropped performance data, which isn't collected anyway.
    sendClientReports: false,
    // A message written for the person (a full sprint, a missing name) isn't a portal bug.
    beforeSend: (event: ErrorEvent, hint?: EventHint) => (userMessage(hint?.originalException) === null ? scrubEvent(event) : null),
    beforeBreadcrumb: (crumb: Breadcrumb) => scrubBreadcrumb(crumb),
    ignoreErrors: [
      // Browser noise that isn't a portal bug.
      "ResizeObserver loop limit exceeded",
      "ResizeObserver loop completed with undelivered notifications",
    ],
  };
}

/** What the test button on Settings → Jobs & Email says, from the tracker's HTTP answer (null: none). */
export function testErrorResult(id: string, status: number | undefined | null): { ok: boolean; message: string } {
  if (status === null) return { ok: false, message: "No answer from the error tracker within 10 seconds. Check that the server can reach it." };
  if (status !== undefined && status >= 200 && status < 300) return { ok: true, message: `Sent. Look for event ${id.slice(0, 8)} in the error tracker.` };
  if (status === 401 || status === 403) return { ok: false, message: `The error tracker refused it (HTTP ${status}): check the DSN's key and project.` };
  return { ok: false, message: `The error tracker refused it${status ? ` (HTTP ${status})` : ""}. Check the DSN.` };
}
