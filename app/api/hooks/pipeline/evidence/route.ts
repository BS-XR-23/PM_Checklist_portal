import { NextResponse } from "next/server";
import { integrationForToken, recordReleaseEvidence } from "@/lib/integrations/pipeline";

export const dynamic = "force-dynamic";

/**
 * The pipeline attaches a report to a release (Phase 4), by default a
 * security scan, which also completes the DevOps scan checklist item:
 *   curl -X POST -H "Authorization: Bearer $PM_PORTAL_TOKEN" \
 *     -F version=1.4.0 -F kind=security-scan -F file=@zap-report.pdf \
 *     https://<portal>/api/hooks/pipeline/evidence
 */
export async function POST(req: Request) {
  const integration = await integrationForToken(req.headers.get("authorization"));
  if (!integration) return NextResponse.json({ error: "Unknown or revoked token." }, { status: 401 });
  if ((Number(req.headers.get("content-length")) || 0) > 11 * 1024 * 1024) return NextResponse.json({ error: "The file is over 10 MB." }, { status: 413 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Send multipart/form-data with version and file fields." }, { status: 400 });
  }
  const version = String(form.get("version") ?? "").trim().slice(0, 60);
  const kind = String(form.get("kind") ?? "security-scan").trim().toLowerCase();
  const file = form.get("file");
  if (!version) return NextResponse.json({ error: "`version` is required." }, { status: 400 });
  if (!file || typeof file === "string") return NextResponse.json({ error: "`file` is required." }, { status: 400 });

  try {
    const r = await recordReleaseEvidence(integration, version, file as File, kind);
    return NextResponse.json({ ok: true, fileId: r.fileId, url: r.url });
  } catch (err) {
    const message = err instanceof Error ? err.message : "The file couldn't be saved.";
    const status = /^No release/.test(message) ? 404 : /isn't accepted|over \d+ ?MB|file type/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
