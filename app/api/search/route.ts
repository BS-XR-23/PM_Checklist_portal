import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/rbac";
import { globalSearch } from "@/lib/search";

export const dynamic = "force-dynamic";

/** Results for the Ctrl+K search, limited to what this user can open (lib/search.ts). */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const result = await globalSearch(user, req.nextUrl.searchParams.get("q"));
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
