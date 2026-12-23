import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/rbac";
import { RAG_LABELS } from "@/lib/rag";
import { formatShortDate } from "@/lib/format";
import { buildXlsxBuffer } from "@/lib/xlsx-export";
import { PORTFOLIO_PROJECT_INCLUDE, buildPortfolioData } from "@/lib/portfolio-data";
import { can } from "@/lib/access-core";

export async function GET(_req: NextRequest) {
  // Same role scope as app/portfolio/page.tsx — guessable URL, so re-check
  // here rather than trusting that only an authorized nav link reaches it.
  const user = await getCurrentUser();
  if (!user || !can(user, "portfolio.view")) {
    return new NextResponse("Not found", { status: 404 });
  }

  const projects = await prisma.project.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    include: PORTFOLIO_PROJECT_INCLUDE,
    relationLoadStrategy: "join",
  });

  const { rows } = buildPortfolioData(projects);
  // Without Sees money the contract value column is left out.
  const showMoney = can(user, "money.seeAll");

  const sheetRows = rows.map((r) => ({
    Project: r.name,
    Client: r.client ?? "",
    PM: r.pmName ?? "",
    Stage: r.stage,
    Health: RAG_LABELS[r.rag],
    "Governance %": Math.round(r.progress * 100),
    "Delivery %": r.deliveryPct != null ? Math.round(r.deliveryPct * 100) : "",
    ...(showMoney ? { "Contract Value": r.contractValue } : {}),
    SPI: r.latestSpi ?? "",
    "Effort Index": r.effortIndex ?? "",
    "Health Reasons": r.healthReasons.join("; "),
    "Open Risks": r.openRisks,
    "Next Milestone": r.nextMilestone ? `${formatShortDate(r.nextMilestone.date)} — ${r.nextMilestone.name}` : "",
    "Contract Status": r.status,
  }));

  const buffer = buildXlsxBuffer("Portfolio", sheetRows);

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Portfolio_Export.xlsx"`,
    },
  });
}
