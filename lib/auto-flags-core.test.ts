import { describe, it, expect } from "vitest";
import { dependencyFlagKey, dependencyNeedsChasing, lowSpiFlag, lowSpiRisk, milestoneNeedsInvoice } from "./auto-flags-core";

describe("lowSpiFlag", () => {
  it("needs two closed sprints", () => {
    expect(lowSpiFlag([{ spi: 0.5 }])).toBeNull();
  });
  it("uses the latest cumulative SPI against the RED line", () => {
    expect(lowSpiFlag([{ spi: 0.7 }, { spi: 0.95 }])).toBeNull();
    expect(lowSpiFlag([{ spi: 1 }, { spi: 0.85 }])).toEqual({ spi: 0.85, sprints: 2 });
  });
  it("describes the risk with the SPI and scales impact", () => {
    expect(lowSpiRisk({ spi: 0.85, sprints: 2 }).description).toContain("0.85");
    expect(lowSpiRisk({ spi: 0.85, sprints: 2 }).impact).toBe("Medium");
    expect(lowSpiRisk({ spi: 0.6, sprints: 3 }).impact).toBe("High");
  });
});

describe("dependencyNeedsChasing", () => {
  const today = new Date(2026, 11, 8);
  const dep = (priority: string, daysAgo: number, status = "Due") => ({ priority, status, expectedDate: new Date(2026, 11, 8 - daysAgo) });
  it("chases urgent dependencies as soon as they're overdue", () => {
    expect(dependencyNeedsChasing(dep("High", 1), today)).toBe(true);
    expect(dependencyNeedsChasing(dep("Extreme", 0), today)).toBe(false);
  });
  it("gives the rest a week's grace", () => {
    expect(dependencyNeedsChasing(dep("Medium", 6), today)).toBe(false);
    expect(dependencyNeedsChasing(dep("Medium", 7), today)).toBe(true);
  });
  it("ignores received or undated dependencies", () => {
    expect(dependencyNeedsChasing(dep("High", 3, "Done"), today)).toBe(false);
    expect(dependencyNeedsChasing({ priority: "High", status: "Due", expectedDate: null }, today)).toBe(false);
  });
  it("keys by expected date so a re-forecast raises a new flag", () => {
    expect(dependencyFlagKey({ id: "d1", expectedDate: new Date("2026-12-01T00:00:00Z") })).toBe("dependency:d1:2026-12-01");
  });
});

describe("milestoneNeedsInvoice", () => {
  it("is a completed milestone with an uninvoiced payment", () => {
    expect(milestoneNeedsInvoice({ status: "COMPLETED", payment: { paymentPct: 20, invoiceStatus: "Not Invoiced" } })).toBe(true);
    expect(milestoneNeedsInvoice({ status: "COMPLETED", payment: { paymentPct: 20, invoiceStatus: "Invoiced" } })).toBe(false);
    expect(milestoneNeedsInvoice({ status: "IN_PROGRESS", payment: { paymentPct: 20, invoiceStatus: "Not Invoiced" } })).toBe(false);
    expect(milestoneNeedsInvoice({ status: "COMPLETED", payment: { paymentPct: 0, invoiceStatus: "Not Invoiced" } })).toBe(false);
    expect(milestoneNeedsInvoice({ status: "COMPLETED", payment: null })).toBe(false);
  });
});
