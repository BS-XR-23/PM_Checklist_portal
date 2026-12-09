import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/integrations/secrets";
import { webhookIssueKey } from "@/lib/integrations/jira-api";
import { syncJiraProject } from "@/lib/integrations/jira-sync";

export const dynamic = "force-dynamic";

/**
 * Jira webhook (Phase 4): Jira calls this link (with the project's webhook
 * token in ?token=) when an issue changes; the portal re-reads just that
 * issue, so a change shows up in seconds instead of at the next 15-minute
 * sync. Sprint events re-run the full sync. Always answers 200 for a known
 * token so Jira doesn't disable the webhook over a portal-side problem
 * (that's in the sync log).
 */
export async function POST(req: Request) {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!token) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const integration = await prisma.projectIntegration.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!integration || integration.kind !== "JIRA" || !integration.enabled) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    // Jira always sends JSON; a test ping may not.
  }
  const event = String((body as { webhookEvent?: unknown } | null)?.webhookEvent ?? "");
  const key = webhookIssueKey(body);
  if (key && !/issue_deleted$/.test(event)) {
    const r = await syncJiraProject(integration, "webhook", key);
    return NextResponse.json({ ok: true, status: r.status });
  }
  if (/^sprint_/.test(event)) {
    // A full sync can outlast Jira's wait for an answer: answer now, sync in the background.
    void syncJiraProject(integration, "webhook").catch((err) => console.error("[jira webhook] sync failed", err));
    return NextResponse.json({ ok: true, status: "queued" }, { status: 202 });
  }
  return NextResponse.json({ ok: true, ignored: event || "no event" });
}
