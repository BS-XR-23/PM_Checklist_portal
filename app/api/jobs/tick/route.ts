import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { tick } from "@/lib/jobs/runner";
import { jobSecret } from "@/lib/jobs/ticker";

export const dynamic = "force-dynamic";

function secretMatches(given: string | null): boolean {
  const expected = jobSecret();
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Runs due background jobs. Called once a minute by lib/jobs/ticker.ts, or by an external cron with the same secret. */
export async function POST(req: Request) {
  if (!secretMatches(req.headers.get("x-job-secret"))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const outcomes = await tick(new Date());
  return NextResponse.json({ outcomes });
}
