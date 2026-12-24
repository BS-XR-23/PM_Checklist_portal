// The Clients page's dashboard figures: unpaid invoices split into overdue
// and due (from the invoice due dates, lib/milestones.ts invoiceDueState),
// money collected per month (from the paid dates), and the totals of the
// rows shown. Pure, tested in client-dashboard-core.test.ts. The contract
// money itself comes from lib/client-summary.ts, so every figure here adds
// up to the same totals as the rest of the portal.

import { trancheAmount } from "@/lib/calculations";
import { invoiceDueState } from "@/lib/milestones";
import { clientKind, type ClientKind, type ClientListRow } from "@/lib/client-list-core";

/** A project's or client's Invoiced (not yet paid) money: overdue past its due date, or still due. */
export type InvoiceStanding = {
  overdue: number;
  overdueCount: number;
  /** Days past due of the oldest overdue invoice; 0 with none. */
  oldestOverdueDays: number;
  /** Not overdue: due later, today, or with no due date. */
  due: number;
  dueCount: number;
  /** Days until the soonest dated invoice falls due; null with none. */
  nextDueDays: number | null;
};

export const NO_INVOICES: InvoiceStanding = { overdue: 0, overdueCount: 0, oldestOverdueDays: 0, due: 0, dueCount: 0, nextDueDays: null };

type PaymentLike = { paymentPct: number; invoiceStatus: string; invoiceDueDate: Date | null; paidAt: Date | null } | null;
export type ProjectPayments = { contractValue: number; milestones: { payment: PaymentLike }[] };

/** One project's unpaid invoices. overdue + due is the project's "awaiting" money. */
export function projectInvoices(p: ProjectPayments, today: Date): InvoiceStanding {
  const s = { ...NO_INVOICES };
  for (const { payment } of p.milestones) {
    if (!payment || payment.invoiceStatus !== "Invoiced" || payment.paymentPct <= 0) continue;
    const amount = trancheAmount(p.contractValue, payment.paymentPct);
    const state = invoiceDueState(payment, today);
    if (state?.kind === "overdue") {
      s.overdue += amount;
      s.overdueCount += 1;
      s.oldestOverdueDays = Math.max(s.oldestOverdueDays, state.days);
    } else {
      s.due += amount;
      s.dueCount += 1;
      if (state) s.nextDueDays = s.nextDueDays === null ? state.days : Math.min(s.nextDueDays, state.days);
    }
  }
  return s;
}

export function sumInvoices(list: InvoiceStanding[]): InvoiceStanding {
  return list.reduce<InvoiceStanding>(
    (t, s) => ({
      overdue: t.overdue + s.overdue,
      overdueCount: t.overdueCount + s.overdueCount,
      oldestOverdueDays: Math.max(t.oldestOverdueDays, s.oldestOverdueDays),
      due: t.due + s.due,
      dueCount: t.dueCount + s.dueCount,
      nextDueDays: s.nextDueDays === null ? t.nextDueDays : t.nextDueDays === null ? s.nextDueDays : Math.min(t.nextDueDays, s.nextDueDays),
    }),
    { ...NO_INVOICES }
  );
}

export type MonthBucket = { key: string; label: string; title: string };

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** The last `n` calendar months, oldest first, ending with this one. */
export function lastMonths(today: Date, n = 6): MonthBucket[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (n - 1 - i), 1);
    return {
      key: monthKey(d),
      label: d.toLocaleDateString("en-US", { month: "short" }),
      title: d.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    };
  });
}

/**
 * Paid money per month, by paid date, for the months given. `undated` is
 * Paid money with no paid date (paid before the dates were recorded), so the
 * page can say what the chart leaves out; paid before the window is left out.
 */
export function collectedByMonth(projects: ProjectPayments[], months: MonthBucket[]): { amounts: number[]; undated: number } {
  const amounts = months.map(() => 0);
  let undated = 0;
  for (const p of projects) {
    for (const { payment } of p.milestones) {
      if (!payment || payment.invoiceStatus !== "Paid" || payment.paymentPct <= 0) continue;
      const amount = trancheAmount(p.contractValue, payment.paymentPct);
      if (!payment.paidAt) {
        undated += amount;
        continue;
      }
      const i = months.findIndex((m) => m.key === monthKey(new Date(payment.paidAt as Date)));
      if (i >= 0) amounts[i] += amount;
    }
  }
  return { amounts, undated };
}

export type ClientDashboardRow = ClientListRow;

export type DashboardTotals = {
  clients: number;
  kinds: Record<ClientKind, number>;
  contract: number;
  collected: number;
  awaiting: number;
  notInvoiced: number;
  invoices: InvoiceStanding;
  openDeals: number;
  openValue: number;
  collectedByMonth: number[];
  paidUndated: number;
};

export const kindOf = (r: Pick<ClientListRow, "projects" | "active" | "openDeals">): ClientKind => clientKind({ projects: r.projects, active: r.active, deals: r.openDeals });

/** Totals of the rows shown, so the cards, charts and table always agree. */
export function dashboardTotals(rows: ClientDashboardRow[], monthCount: number): DashboardTotals {
  const kinds: Record<ClientKind, number> = { active: 0, past: 0, prospect: 0, none: 0 };
  const byMonth = Array.from({ length: monthCount }, () => 0);
  let contract = 0, collected = 0, awaiting = 0, notInvoiced = 0, openDeals = 0, openValue = 0, paidUndated = 0;
  for (const r of rows) {
    kinds[kindOf(r)] += 1;
    contract += r.money.contractValue;
    collected += r.money.collected;
    awaiting += r.money.awaiting;
    notInvoiced += r.money.notInvoiced;
    openDeals += r.openDeals;
    openValue += r.openValue;
    paidUndated += r.paidUndated;
    r.collectedByMonth.forEach((v, i) => {
      if (i < monthCount) byMonth[i] += v;
    });
  }
  return {
    clients: rows.length,
    kinds,
    contract,
    collected,
    awaiting,
    notInvoiced,
    invoices: sumInvoices(rows.map((r) => r.invoices)),
    openDeals,
    openValue,
    collectedByMonth: byMonth,
    paidUndated,
  };
}

/**
 * A signed contract as bar segments, each a share of the contract value:
 * collected, invoiced and due, invoiced and overdue, not invoiced yet.
 * Shares add up to 1 (all 0 with no contract value).
 */
export function moneySegments(m: { contractValue: number; collected: number; notInvoiced: number }, inv: Pick<InvoiceStanding, "overdue" | "due">) {
  const total = m.contractValue;
  const share = (v: number) => (total > 0 ? Math.max(0, v) / total : 0);
  return { collected: share(m.collected), due: share(inv.due), overdue: share(inv.overdue), toBill: share(m.notInvoiced) };
}
