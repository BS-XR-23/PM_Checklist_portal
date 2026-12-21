import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/rbac";
import { canReadGuide } from "@/lib/help-core";
import { helpTopic } from "@/lib/help";

export const dynamic = "force-dynamic";

/** One section of the user guide, for the "?" panel (components/layout/help-panel.tsx). */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const topic = canReadGuide(user.role) ? helpTopic(req.nextUrl.searchParams.get("topic") ?? "") : null;
  if (!topic) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(topic, { headers: { "Cache-Control": "private, no-store" } });
}
