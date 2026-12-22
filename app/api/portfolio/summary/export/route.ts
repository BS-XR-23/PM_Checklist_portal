import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/rbac";
import { canViewPresales } from "@/lib/presales-pipeline";
import { buildXlsxWorkbook } from "@/lib/xlsx-export";
import { loadSummary, SUMMARY_ROLES } from "@/lib/portfolio-summary";
import { summaryFileName, summarySheets } from "@/lib/portfolio-summary-core";

/** The Portfolio Summary for the same period as the page, as Excel. Same roles as the page. */
export async function GET(req: NextRequest) {
  // A guessable URL, so check the role here too.
  const user = await getCurrentUser();
  if (!user || !(SUMMARY_ROLES as readonly string[]).includes(user.role)) return new NextResponse("Not found", { status: 404 });

  const q = req.nextUrl.searchParams;
  const { period, report } = await loadSummary({ period: q.get("period") ?? undefined, from: q.get("from") ?? undefined, to: q.get("to") ?? undefined }, canViewPresales(user.role));
  const buffer = buildXlsxWorkbook(summarySheets(period, report));

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${summaryFileName(period)}"`,
    },
  });
}
