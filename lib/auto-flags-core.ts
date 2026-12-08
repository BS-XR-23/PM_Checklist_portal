// Automatic flags: risks and action items the portal raises by itself from
// data it already has. Pure (no DB) — tested in auto-flags-core.test.ts; the
// daily job is lib/jobs/auto-flags.ts.
//
// Each flag has a stable key (RiskItem/ActionItem.autoKey, unique per
// project), so it's raised once. An action item is marked Done by itself
// when its cause goes away; a risk is left for the PM to close, because
// closing a risk is a judgement call.

import { isDependencyOverdue, isUrgentDependency, type DependencyLike } from "@/lib/dependencies";
import { SPI_RED_BELOW } from "@/lib/project-health";

export const LOW_SPI_KEY = "low-spi";
export const MIN_CLOSED_SPRINTS_FOR_SPI = 2;
/** Non-urgent dependencies get this many days' grace before an action item is raised. */
export const NON_URGENT_GRACE_DAYS = 7;

/** A low-SPI risk once at least two sprints are closed and cumulative SPI is under the RED line. */
export function lowSpiFlag(spiHistory: { spi: number }[]): { spi: number; sprints: number } | null {
  if (spiHistory.length < MIN_CLOSED_SPRINTS_FOR_SPI) return null;
  const spi = spiHistory[spiHistory.length - 1].spi;
  return spi < SPI_RED_BELOW ? { spi, sprints: spiHistory.length } : null;
}

export function lowSpiRisk(flag: { spi: number; sprints: number }) {
  return {
    type: "Risk",
    category: "Schedule",
    description: `Schedule slipping: cumulative SPI is ${flag.spi.toFixed(2)} after ${flag.sprints} closed sprints (below ${SPI_RED_BELOW.toFixed(2)}).`,
    probability: "High",
    impact: flag.spi < 0.75 ? "High" : "Medium",
    mitigation: "Review scope and capacity for the next sprints; agree a recovery plan or a re-baseline with the client.",
    notes: "Raised automatically by the portal from Delivery's SPI.",
  };
}

/** The dependency's flag key — includes its expected date, so a re-forecast that slips again raises a new one. */
export function dependencyFlagKey(dep: { id: string; expectedDate: Date | null }): string {
  return `dependency:${dep.id}:${dep.expectedDate ? dep.expectedDate.toISOString().slice(0, 10) : "none"}`;
}

/** Overdue and worth chasing: urgent ones at once, the rest after a week's grace. */
export function dependencyNeedsChasing(dep: DependencyLike, today: Date): boolean {
  if (!isDependencyOverdue(dep, today)) return false;
  if (isUrgentDependency(dep)) return true;
  const graceEnd = new Date(dep.expectedDate as Date);
  graceEnd.setDate(graceEnd.getDate() + NON_URGENT_GRACE_DAYS);
  return today.getTime() >= graceEnd.getTime();
}

export function invoiceFlagKey(milestoneId: string): string {
  return `invoice:${milestoneId}`;
}

/** A completed milestone that carries a payment and hasn't been invoiced. */
export function milestoneNeedsInvoice(m: { status: string; payment: { paymentPct: number; invoiceStatus: string } | null }): boolean {
  return m.status === "COMPLETED" && !!m.payment && m.payment.paymentPct > 0 && m.payment.invoiceStatus === "Not Invoiced";
}

export function addDays(d: Date, days: number): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  out.setDate(out.getDate() + days);
  return out;
}
