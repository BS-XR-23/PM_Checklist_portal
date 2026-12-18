import "server-only";
import type { HealthRag } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PORTFOLIO_PROJECT_INCLUDE } from "@/lib/portfolio-data";
import { snapshotSummary, snapshotValues, snapshotWeekOf } from "@/lib/health-snapshot-core";

/**
 * Weekly job: stores each active project's health (RAG, SPI, Governance %,
 * Delivery %, open high risks, overdue items) for this week, so it can be
 * shown as a trend. Running it again in the same week replaces that week's
 * figures. Archived and deleted projects are skipped: they have no live health.
 */
export async function runHealthSnapshots(now: Date = new Date(), timeZone?: string): Promise<string> {
  const weekOf = snapshotWeekOf(now, timeZone);
  const week = new Date(`${weekOf}T00:00:00Z`);
  const projects = await prisma.project.findMany({
    where: { status: "ACTIVE", deletedAt: null },
    include: PORTFOLIO_PROJECT_INCLUDE,
    relationLoadStrategy: "join",
  });

  const rags: HealthRag[] = [];
  for (const p of projects) {
    const values = snapshotValues(p, now);
    await prisma.healthSnapshot.upsert({
      where: { projectId_weekOf: { projectId: p.id, weekOf: week } },
      create: { projectId: p.id, weekOf: week, ...values },
      update: { ...values, takenAt: now },
    });
    rags.push(values.rag);
  }
  return snapshotSummary(weekOf, rags);
}
