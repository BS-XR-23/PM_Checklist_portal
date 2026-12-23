import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/rbac";
import { canViewPresales } from "@/lib/presales-pipeline";
import { buildXlsxWorkbook } from "@/lib/xlsx-export";
import { loadSummary } from "@/lib/portfolio-summary";
import { summaryFileName, summarySheets } from "@/lib/portfolio-summary-core";
import { can } from "@/lib/access-core";

/** The Portfolio Summary for the same period as the page, as Excel. Same roles as the page. */
export async function GET(req: NextRequest) {
  // A guessable URL, so check the role here too.
  const user = await getCurrentUser();
  if (!user || !can(user, "portfolio.view")) return new NextResponse("Not found", { status: 404 });

  const q = req.nextUrl.searchParams;
  const { period, report } = await loadSummary({ period: q.get("period") ?? undefined, from: q.get("from") ?? undefined, to: q.get("to") ?? undefined }, canViewPresales(user));
  const buffer = buildXlsxWorkbook(summarySheets(period, report, { money: can(user, "money.seeAll"), dealValues: can(user, "presales.money") }));

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${summaryFileName(period)}"`,
    },
  });
}
