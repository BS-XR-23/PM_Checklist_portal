import { describe, it, expect } from "vitest";
import { summarizeMilestones, milestoneDueDate, type MilestoneLike, contractMoneySplit, actualDateForStatus, milestoneFlags, paymentDatesForStatus, paymentDatesProblem, invoiceDueState, DEFAULT_PAYMENT_TERMS_DAYS } from "./milestones";

const TODAY = new Date("2026-06-15T10:00:00Z");

function ms(overrides: Partial<MilestoneLike> = {}): MilestoneLike {
  return {
    id: "m",
    name: "Milestone",
    status: "NOT_STARTED",
    plannedDate: null,
    forecastDate: null,
    actualDate: null,
    payment: null,
    ...overrides,
  };
}

describe("milestoneDueDate", () => {
  it("prefers the forecast over the plan", () => {
    expect(milestoneDueDate({ plannedDate: new Date("2026-06-01"), forecastDate: new Date("2026-07-01") })).toEqual(new Date("2026-07-01"));
    expect(milestoneDueDate({ plannedDate: new Date("2026-06-01"), forecastDate: null })).toEqual(new Date("2026-06-01"));
  });
});

describe("summarizeMilestones", () => {
  it("never reports an overdue milestone as 'next' — overdue ones are listed separately", () => {
    const s = summarizeMilestones(
      [
        ms({ name: "DoR Approved", plannedDate: new Date("2026-06-01") }), // overdue
        ms({ name: "MVP", plannedDate: new Date("2026-07-01") }),
        ms({ name: "Done already", status: "COMPLETED", plannedDate: new Date("2026-05-01") }),
      ],
      100000,
      TODAY
    );
    expect(s.nextMilestone?.name).toBe("MVP");
    expect(s.overdue.map((o) => o.name)).toEqual(["DoR Approved"]);
  });

  it("a milestone due today is next, not overdue", () => {
    const s = summarizeMilestones([ms({ name: "Today", plannedDate: new Date("2026-06-15T00:00:00Z") })], 0, TODAY);
    expect(s.nextMilestone?.name).toBe("Today");
    expect(s.overdue).toEqual([]);
  });

  it("planned end is the latest milestone date (actual if done, else due), ignoring N/A", () => {
    const s = summarizeMilestones(
      [
        ms({ status: "COMPLETED", plannedDate: new Date("2026-03-01"), actualDate: new Date("2026-03-10") }),
        ms({ plannedDate: new Date("2026-08-01"), forecastDate: new Date("2026-09-01") }),
        ms({ status: "NOT_APPLICABLE", plannedDate: new Date("2027-01-01") }),
      ],
      0,
      TODAY
    );
    expect(s.plannedEnd).toEqual(new Date("2026-09-01"));
  });

  it("next payment skips 0% and already-invoiced tranches, and picks the earliest due", () => {
    const s = summarizeMilestones(
      [
        ms({ name: "Zero tranche", plannedDate: new Date("2026-01-01"), payment: { paymentPct: 0, invoiceStatus: "Not Invoiced" } }),
        ms({ name: "Billed", plannedDate: new Date("2026-02-01"), payment: { paymentPct: 0.2, invoiceStatus: "Invoiced" } }),
        ms({ name: "Later", plannedDate: new Date("2026-09-01"), payment: { paymentPct: 0.4, invoiceStatus: "Not Invoiced" } }),
        ms({ name: "Sooner", plannedDate: new Date("2026-07-01"), payment: { paymentPct: 0.3, invoiceStatus: "Not Invoiced" } }),
      ],
      100000,
      TODAY
    );
    expect(s.nextPayment).toEqual({ name: "Sooner", date: new Date("2026-07-01"), amount: 30000 });
  });

  it("totals paid, invoiced, and allocated payment % across milestones", () => {
    const s = summarizeMilestones(
      [
        ms({ payment: { paymentPct: 0.2, invoiceStatus: "Paid" } }),
        ms({ payment: { paymentPct: 0.3, invoiceStatus: "Invoiced" } }),
        ms({ payment: { paymentPct: 0.5, invoiceStatus: "Not Invoiced" } }),
        ms({ payment: null }),
      ],
      89500,
      TODAY
    );
    expect(s.paidAmount).toBeCloseTo(17900);
    expect(s.invoicedAmount).toBeCloseTo(26850);
    expect(s.totalAllocatedPct).toBeCloseTo(1);
  });
});

describe("contractMoneySplit", () => {
  it("splits the contract into collected, awaiting, scheduled and unallocated", () => {
    expect(contractMoneySplit(1000, { paidAmount: 200, invoicedAmount: 100, totalAllocatedPct: 0.6 })).toEqual({
      contractValue: 1000,
      collected: 200,
      awaiting: 100,
      scheduled: 300,
      unallocated: 400,
    });
  });
  it("never goes negative when payments are over-allocated", () => {
    const s = contractMoneySplit(1000, { paidAmount: 0, invoicedAmount: 0, totalAllocatedPct: 1.2 });
    expect(s.scheduled).toBe(1000);
    expect(s.unallocated).toBe(0);
  });
});

describe("actualDateForStatus", () => {
  const today = new Date("2026-10-15T00:00:00");
  it("stamps today on completion when empty, keeps an existing date", () => {
    expect(actualDateForStatus("COMPLETED", null, today)).toBe(today);
    expect(actualDateForStatus("COMPLETED", new Date("2026-10-01"), today)).toBeUndefined();
  });
  it("clears the date when reopened; Not Applicable leaves it alone", () => {
    expect(actualDateForStatus("IN_PROGRESS", new Date("2026-10-01"), today)).toBeNull();
    expect(actualDateForStatus("NOT_STARTED", null, today)).toBeUndefined();
    expect(actualDateForStatus("NOT_APPLICABLE", null, today)).toBeUndefined();
  });
});

describe("milestoneFlags", () => {
  const today = new Date("2026-10-15T12:00:00");
  const base = { status: "NOT_STARTED", plannedDate: null as Date | null, forecastDate: null as Date | null, actualDate: null as Date | null, payment: null as { paymentPct: number; invoiceStatus: string; clientSignoff: string } | null };
  const texts = (m: typeof base, showMoney = true) => milestoneFlags(m, today, showMoney).map((f) => f.text);

  it("flags a paid, signed-off milestone that isn't completed and has no date (the DED case)", () => {
    const m = { ...base, payment: { paymentPct: 0.2, invoiceStatus: "Paid", clientSignoff: "Signed" } };
    expect(texts(m)).toEqual(["Paid but not completed — update the status", "No date", "Client sign-off is Signed but not completed"]);
    expect(texts(m, false)).toEqual(["No date", "Client sign-off is Signed but not completed"]);
  });
  it("flags overdue and slipped forecasts", () => {
    expect(texts({ ...base, plannedDate: new Date("2026-10-10T00:00:00") })).toEqual(["Overdue by 5 days"]);
    expect(texts({ ...base, plannedDate: new Date("2026-10-20T00:00:00"), forecastDate: new Date("2026-10-27T00:00:00") })).toEqual(["Forecast 7 days after plan"]);
  });
  it("a completed milestone: missing actual date, ready to invoice — but never overdue", () => {
    const m = { ...base, status: "COMPLETED", plannedDate: new Date("2026-01-01"), payment: { paymentPct: 0.3, invoiceStatus: "Not Invoiced", clientSignoff: "Signed" } };
    expect(texts(m)).toEqual(["No actual date", "Ready to invoice"]);
    expect(texts(m, false)).toEqual(["No actual date"]);
  });
});

describe("paymentDatesForStatus", () => {
  const today = new Date("2026-12-24T00:00:00");
  const none = { invoicedAt: null, invoiceDueDate: null, paidAt: null };

  it("Invoiced stamps the invoice date and a due date after the default terms", () => {
    expect(DEFAULT_PAYMENT_TERMS_DAYS).toBe(30);
    expect(paymentDatesForStatus("Invoiced", none, today)).toEqual({ invoicedAt: today, invoiceDueDate: new Date("2027-01-23T00:00:00") });
  });
  it("keeps dates already set, and counts the due date from an existing invoice date", () => {
    const invoicedAt = new Date("2026-12-01T00:00:00");
    expect(paymentDatesForStatus("Invoiced", { ...none, invoicedAt }, today)).toEqual({ invoiceDueDate: new Date("2026-12-31T00:00:00") });
    expect(paymentDatesForStatus("Invoiced", { invoicedAt, invoiceDueDate: new Date("2026-12-15T00:00:00"), paidAt: null }, today)).toEqual({});
  });
  it("Paid stamps the paid date, and the invoice dates when skipped straight to Paid", () => {
    expect(paymentDatesForStatus("Paid", none, today)).toEqual({ invoicedAt: today, invoiceDueDate: new Date("2027-01-23T00:00:00"), paidAt: today });
    const invoiced = { invoicedAt: new Date("2026-12-01T00:00:00"), invoiceDueDate: new Date("2026-12-31T00:00:00"), paidAt: null };
    expect(paymentDatesForStatus("Paid", invoiced, today)).toEqual({ paidAt: today });
  });
  it("back to Invoiced clears only the paid date; Not Invoiced clears all three", () => {
    const paid = { invoicedAt: new Date("2026-12-01T00:00:00"), invoiceDueDate: new Date("2026-12-31T00:00:00"), paidAt: new Date("2026-12-20T00:00:00") };
    expect(paymentDatesForStatus("Invoiced", paid, today)).toEqual({ paidAt: null });
    expect(paymentDatesForStatus("Not Invoiced", paid, today)).toEqual({ invoicedAt: null, invoiceDueDate: null, paidAt: null });
    expect(paymentDatesForStatus("Not Invoiced", none, today)).toEqual({});
  });
  it("takes other payment terms", () => {
    expect(paymentDatesForStatus("Invoiced", none, today, 15).invoiceDueDate).toEqual(new Date("2027-01-08T00:00:00"));
  });
});

describe("paymentDatesProblem", () => {
  const invoicedAt = new Date("2026-12-10T00:00:00");
  it("refuses a due or paid date before the invoice date", () => {
    expect(paymentDatesProblem({ invoicedAt, invoiceDueDate: new Date("2026-12-09T00:00:00"), paidAt: null })).toMatch(/due date/);
    expect(paymentDatesProblem({ invoicedAt, invoiceDueDate: null, paidAt: new Date("2026-12-01T00:00:00") })).toMatch(/paid date/);
  });
  it("accepts same-day and later dates, and missing ones", () => {
    expect(paymentDatesProblem({ invoicedAt, invoiceDueDate: invoicedAt, paidAt: invoicedAt })).toBeNull();
    expect(paymentDatesProblem({ invoicedAt: null, invoiceDueDate: new Date("2026-01-01T00:00:00"), paidAt: null })).toBeNull();
  });
});

describe("invoiceDueState", () => {
  const today = new Date("2026-12-24T15:30:00");
  const due = (d: string | null, invoiceStatus = "Invoiced") => invoiceDueState({ invoiceStatus, invoiceDueDate: d ? new Date(`${d}T00:00:00`) : null }, today);
  it("counts whole days to or past the due date", () => {
    expect(due("2027-01-08")).toEqual({ kind: "due", days: 15 });
    expect(due("2026-12-24")).toEqual({ kind: "due", days: 0 });
    expect(due("2026-12-23")).toEqual({ kind: "overdue", days: 1 });
    expect(due("2026-11-22")).toEqual({ kind: "overdue", days: 32 });
  });
  it("is null unless Invoiced with a due date", () => {
    expect(due(null)).toBeNull();
    expect(due("2026-11-22", "Paid")).toBeNull();
    expect(due("2026-11-22", "Not Invoiced")).toBeNull();
  });
});
