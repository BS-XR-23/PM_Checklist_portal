// What GET /api/health reports. Pure (the database read is passed in): tested
// in health-core.test.ts.

export type Health = { status: "ok" } | { status: "down"; reason: "database" | "migrations" };

export const HEALTH_TIMEOUT_MS = 5_000;

/**
 * "database": it can't be reached, or doesn't answer in time. "migrations": it
 * answers, but lacks a migration this build was made with, so pages would fail
 * (new code went live on an old database on 10 Dec 2026, when a plain "is the
 * database up" check would have passed).
 */
export async function checkHealth(expected: string[], readApplied: () => Promise<string[]>, timeoutMs = HEALTH_TIMEOUT_MS): Promise<Health> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const applied = new Set(
      await Promise.race([
        readApplied(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`No answer from the database in ${timeoutMs} ms`)), timeoutMs);
        }),
      ])
    );
    const missing = expected.filter((name) => !applied.has(name));
    if (missing.length === 0) return { status: "ok" };
    console.error(`Health check: the database is missing ${missing.length} migration(s): ${missing.join(", ")}`);
    return { status: "down", reason: "migrations" };
  } catch (err) {
    console.error("Health check: the database can't be read.", err);
    return { status: "down", reason: "database" };
  } finally {
    clearTimeout(timer);
  }
}

/** Runs `check` at most once per `ttlMs`; calls in between, or while one is running, share its result. */
export function cached<T>(check: () => Promise<T>, ttlMs: number, now: () => number = Date.now): () => Promise<T> {
  let last: { at: number; result: Promise<T> } | null = null;
  return () => {
    if (!last || now() - last.at >= ttlMs) last = { at: now(), result: check() };
    return last.result;
  };
}
