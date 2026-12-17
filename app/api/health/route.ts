import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { cached, checkHealth } from "@/lib/health-core";

export const dynamic = "force-dynamic";

// The migrations in the code when this build was made (next.config.mjs).
const expected = (process.env.BUILD_MIGRATIONS ?? "").split(",").filter(Boolean);

async function appliedMigrations(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
    SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
  return rows.map((r) => r.migration_name);
}

// Anyone can call this, so it reads the database at most once every 10 seconds.
const health = cached(() => checkHealth(expected, appliedMigrations), 10_000);

/** For an uptime monitor: 200 when the portal can serve pages, else 503. No sign-in, and no data in the answer. */
export async function GET() {
  const result = await health();
  return NextResponse.json(result, { status: result.status === "ok" ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
