import { NextResponse } from "next/server";
import { integrationForToken, recordReleaseEvent } from "@/lib/integrations/pipeline";
import { parseReleaseEvent } from "@/lib/integrations/pipeline-core";

export const dynamic = "force-dynamic";

/**
 * A deploy step reports a release (Phase 4):
 *   curl -X POST -H "Authorization: Bearer $PM_PORTAL_TOKEN" -H "Content-Type: application/json" \
 *     -d '{"version":"1.4.0","environment":"production","status":"succeeded","build":"512"}' \
 *     https://<portal>/api/hooks/pipeline/releases
 * The token is the project's (Setup → Integrations); it decides the project.
 */
export async function POST(req: Request) {
  const integration = await integrationForToken(req.headers.get("authorization"));
  if (!integration) return NextResponse.json({ error: "Unknown or revoked token." }, { status: 401 });
  if ((Number(req.headers.get("content-length")) || 0) > 64 * 1024) return NextResponse.json({ error: "The JSON is over 64 KB." }, { status: 413 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send JSON with Content-Type: application/json." }, { status: 400 });
  }
  const parsed = parseReleaseEvent(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const r = await recordReleaseEvent(integration, parsed.event);
    return NextResponse.json({ ok: true, releaseId: r.releaseId, created: r.created, deploymentStatus: r.status });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "The release couldn't be saved." }, { status: 500 });
  }
}
