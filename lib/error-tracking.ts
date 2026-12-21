import "server-only";
import { errorTrackingDsn, testErrorResult } from "@/lib/error-tracking-core";

// Reports an error the app caught and handled itself (a failed background
// job, say), which error tracking wouldn't otherwise see. Anything logged
// with console.error on the server is reported already (sentry.server.config.ts).
// Never throws, and does nothing when error tracking is off.
//
// The SDK is imported inside `if (process.env.NEXT_PUBLIC_SENTRY_DSN)` so a
// build without a DSN leaves it out (next.config.mjs always defines the name).
export async function reportError(err: unknown, context: { tags?: Record<string, string>; extra?: Record<string, unknown> } = {}): Promise<string | undefined> {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN && errorTrackingDsn()) {
    try {
      const Sentry = await import("@sentry/nextjs");
      return Sentry.captureException(err, { tags: context.tags, extra: context.extra });
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Sends a test error and waits for the error tracker's answer, for the
 * button on Settings → Jobs & Email. Says whether it was accepted.
 */
export async function sendTestError(by: string): Promise<{ ok: boolean; message: string }> {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN && errorTrackingDsn()) {
    const Sentry = await import("@sentry/nextjs");
    const client = Sentry.getClient();
    if (!client) return { ok: false, message: "Error tracking didn't start on this server. Check the server log." };

    let id = "";
    let status: number | undefined | null = null; // null: no answer yet
    const stop = client.on("afterSendEvent", (event, response) => {
      if (event.event_id === id) status = response?.statusCode;
    });
    try {
      id = Sentry.captureException(new Error(`Test error from Settings → Jobs & Email, sent by user ${by}`), { tags: { test: "true" } });
      await Sentry.flush(10_000);
    } finally {
      stop();
    }
    return testErrorResult(id, status);
  }
  return { ok: false, message: "Error tracking is off: set NEXT_PUBLIC_SENTRY_DSN in the server's .env, then rebuild and restart." };
}
