// How many database connections each copy of the app may open.
//
// Every copy (each pm2 instance, each dev server) keeps its own Prisma pool,
// and they all share Supabase's session pooler, which refuses new sessions
// past its pool size (EMAXCONNSESSION). Without a limit Prisma opens up to
// 2 × CPU cores + 1 per copy: 21 on a 10-core laptop, more than the whole
// pooler. So the app always sets one:
//
// 1. connection_limit in DATABASE_URL, if it's there;
// 2. else DB_CONNECTION_LIMIT;
// 3. else 5 on a server, 2 in development (local .env points at the shared
//    database, and a dev server needs few).
//
// Choosing the number: (Supabase pool size − 5 kept free for the dashboard,
// migrations, backups and dev servers) ÷ copies of the app. See the README.

export const DEFAULT_LIMIT = { production: 5, development: 2 } as const;

export type PoolSettings = {
  url: string;
  limit: number;
  source: "url" | "env" | "default";
};

function positiveInt(value: string | null | undefined): number | null {
  if (!value || !/^\d+$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return n >= 1 ? n : null;
}

/**
 * DATABASE_URL with a connection_limit, and where the limit came from.
 * Returns null when there's no usable URL (a build without a database), so
 * Prisma falls back to its own handling.
 */
export function poolSettings(
  databaseUrl: string | undefined,
  env: { DB_CONNECTION_LIMIT?: string; NODE_ENV?: string } = process.env,
): PoolSettings | null {
  if (!databaseUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    return null;
  }
  const inUrl = positiveInt(parsed.searchParams.get("connection_limit"));
  if (inUrl !== null) return { url: databaseUrl, limit: inUrl, source: "url" };

  const fromEnv = positiveInt(env.DB_CONNECTION_LIMIT);
  const limit = fromEnv ?? (env.NODE_ENV === "production" ? DEFAULT_LIMIT.production : DEFAULT_LIMIT.development);
  parsed.searchParams.set("connection_limit", String(limit));
  return { url: parsed.toString(), limit, source: fromEnv !== null ? "env" : "default" };
}
