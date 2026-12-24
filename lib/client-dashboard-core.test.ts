import { describe, expect, it } from "vitest";
import { NO_INVOICES, collectedByMonth, dashboardTotals, lastMonths, moneySegments, projectInvoices, sumInvoices, type ProjectPayments } from "./client-dashboard-core";
import type { ClientListRow } from "./client-list-core";

const TODAY = new Date("2026-12-24T15:00:00");
const d = (s: string) => new Date(`${s}T00:00:00`);
const pay = (paymentPct: number, invoiceStatus: string, o: { due?: string; paid?: string } = {}) => ({
  payment: { paymentPct, invoiceStatus, invoiceDueDate: o.due ? d(o.due) : null, paidAt: o.paid ? d(o.paid) : null },
});

const DED: ProjectPayments = {
  contractValue: 89_500,
  milestones: [pay(0.1, "Invoiced", { due: "2026-11-22" }), pay(0.2, "Paid", { paid: "2026-10-15" }), pay(0.3, "Not Invoiced"), { payment: null }],
};
const NAVY: ProjectPayments = {
  contractValue: 7_800,
  milestones: [pay(0.1, "Invoiced", { due: "2027-01-08" }), pay(0.1, "Invoiced"), pay(0.2, "Paid"), pay(0.1, "Paid", { paid: "2026-12-02" })],
};

describe("projectInvoices", () => {
  it("splits Invoiced money into overdue and due by the due date", () => {
    expect(projectInvoices(DED, TODAY)).toEqual({ overdue: 8_950, overdueCount: 1, oldestOverdueDays: 32, due: 0, dueCount: 0, nextDueDays: null });
  });
  it("counts an invoice with no due date as due, without a next due day", () => {
    expect(projectInvoices(NAVY, TODAY)).toEqual({ overdue: 0, overdueCount: 0, oldestOverdueDays: 0, due: 1_560, dueCount: 2, nextDueDays: 15 });
  });
  it("is empty with no unpaid invoices", () => {
    expect(projectInvoices({ contractValue: 1_000, milestones: [pay(0.5, "Paid")] }, TODAY)).toEqual(NO_INVOICES);
  });
});

describe("sumInvoices", () => {
  it("adds amounts and counts, keeps the oldest overdue and the soonest due", () => {
    const a = { ...NO_INVOICES, overdue: 100, overdueCount: 1, oldestOverdueDays: 10, nextDueDays: 7 };
    const b = { ...NO_INVOICES, overdue: 50, overdueCount: 2, oldestOverdueDays: 40, due: 20, dueCount: 1, nextDueDays: 3 };
    expect(sumInvoices([a, b, NO_INVOICES])).toEqual({ overdue: 150, overdueCount: 3, oldestOverdueDays: 40, due: 20, dueCount: 1, nextDueDays: 3 });
    expect(sumInvoices([])).toEqual(NO_INVOICES);
  });
});

describe("lastMonths", () => {
  it("gives the last six months, oldest first, across a year end", () => {
    expect(lastMonths(TODAY).map((m) => m.key)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(lastMonths(new Date("2027-02-10T12:00:00"), 3).map((m) => `${m.key} ${m.label}`)).toEqual(["2026-12 Dec", "2027-01 Jan", "2027-02 Feb"]);
    expect(lastMonths(TODAY)[0].title).toBe("July 2026");
  });
});

describe("collectedByMonth", () => {
  it("puts paid money in its paid month and reports paid money with no date", () => {
    const months = lastMonths(TODAY);
    expect(collectedByMonth([DED, NAVY], months)).toEqual({ amounts: [0, 0, 0, 17_900, 0, 780], undated: 1_560 });
  });
  it("leaves out money paid before the window", () => {
    expect(collectedByMonth([{ contractValue: 1_000, milestones: [pay(1, "Paid", { paid: "2025-01-05" })] }], lastMonths(TODAY))).toEqual({ amounts: [0, 0, 0, 0, 0, 0], undated: 0 });
  });
});

describe("dashboardTotals", () => {
  const money = (contractValue: number, collected: number, awaiting: number) => ({ contractValue, collected, awaiting, scheduled: 0, unallocated: contractValue - collected - awaiting, notInvoiced: contractValue - collected - awaiting });
  const row = (o: Partial<ClientListRow>): ClientListRow => ({
    id: "x",
    name: "X",
    industry: null,
    projects: 0,
    active: 0,
    money: money(0, 0, 0),
    invoices: { ...NO_INVOICES },
    collectedByMonth: [0, 0],
    paidUndated: 0,
    openDeals: 0,
    openValue: 0,
    lastUpdated: null,
    ...o,
  });
  it("adds up what the cards and charts show, and counts each kind of client", () => {
    const t = dashboardTotals(
      [
        row({ projects: 1, active: 1, money: money(89_500, 16_340, 8_950), invoices: { ...NO_INVOICES, overdue: 8_950, overdueCount: 1, oldestOverdueDays: 32 }, collectedByMonth: [100, 200] }),
        row({ projects: 1, active: 1, money: money(7_800, 1_560, 780), invoices: { ...NO_INVOICES, due: 780, dueCount: 1, nextDueDays: 15 }, collectedByMonth: [0, 50], paidUndated: 10 }),
        row({ openDeals: 1, openValue: 10_000 }),
        row({}),
        row({ projects: 2 }),
      ],
      2
    );
    expect(t.kinds).toEqual({ active: 2, prospect: 1, none: 1, past: 1 });
    expect([t.clients, t.contract, t.collected, t.awaiting, t.notInvoiced]).toEqual([5, 97_300, 17_900, 9_730, 69_670]);
    expect(t.invoices.overdue + t.invoices.due).toBe(t.awaiting);
    expect([t.openDeals, t.openValue, t.paidUndated]).toEqual([1, 10_000, 10]);
    expect(t.collectedByMonth).toEqual([100, 250]);
  });
});

describe("moneySegments", () => {
  it("gives each part as a share of the contract, adding up to 1", () => {
    const s = moneySegments({ contractValue: 1_000, collected: 200, notInvoiced: 600 }, { overdue: 150, due: 50 });
    expect(s).toEqual({ collected: 0.2, due: 0.05, overdue: 0.15, toBill: 0.6 });
    expect(moneySegments({ contractValue: 0, collected: 0, notInvoiced: 0 }, { overdue: 0, due: 0 })).toEqual({ collected: 0, due: 0, overdue: 0, toBill: 0 });
  });
});
