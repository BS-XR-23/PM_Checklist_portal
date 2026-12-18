import { describe, expect, it } from "vitest";
import { canViewClientPages, projectMoney, projectOrder, sumMoney } from "./client-summary";
import type { MilestoneLike } from "./milestones";

const today = new Date("2026-12-18T09:00:00Z");
let n = 0;
const ms = (paymentPct: number, invoiceStatus: string): MilestoneLike => ({
  id: `m${++n}`,
  name: `M${n}`,
  status: "IN_PROGRESS",
  plannedDate: null,
  forecastDate: null,
  actualDate: null,
  payment: { paymentPct, invoiceStatus },
});

describe("projectMoney", () => {
  it("splits the contract into collected, awaiting payment, scheduled and not on a milestone", () => {
    const m = projectMoney({ contractValue: 100_000, milestones: [ms(0.3, "Paid"), ms(0.2, "Invoiced"), ms(0.4, "Not Invoiced")] }, today);
    expect(m).toEqual({ contractValue: 100_000, collected: 30_000, awaiting: 20_000, scheduled: 40_000, unallocated: 10_000 });
  });
  it("a project with no milestones has its whole contract unallocated", () => {
    expect(projectMoney({ contractValue: 5_000, milestones: [] }, today)).toMatchObject({ collected: 0, awaiting: 0, scheduled: 0, unallocated: 5_000 });
  });
});

describe("sumMoney", () => {
  it("adds the projects up, and not invoiced = scheduled + not on a milestone", () => {
    const a = projectMoney({ contractValue: 100_000, milestones: [ms(0.5, "Paid"), ms(0.5, "Not Invoiced")] }, today);
    const b = projectMoney({ contractValue: 20_000, milestones: [ms(0.25, "Invoiced")] }, today);
    expect(sumMoney([a, b])).toEqual({ contractValue: 120_000, collected: 50_000, awaiting: 5_000, scheduled: 50_000, unallocated: 15_000, notInvoiced: 65_000 });
  });
  it("is all zeros for a client with no projects", () => {
    expect(sumMoney([])).toEqual({ contractValue: 0, collected: 0, awaiting: 0, scheduled: 0, unallocated: 0, notInvoiced: 0 });
  });
});

describe("projectOrder", () => {
  it("lists active projects before archived ones, by name", () => {
    const rows = [
      { status: "ARCHIVED", name: "Alpha" },
      { status: "ACTIVE", name: "Zeta" },
      { status: "ACTIVE", name: "Beta" },
    ];
    expect(rows.sort(projectOrder).map((r) => r.name)).toEqual(["Beta", "Zeta", "Alpha"]);
  });
});

describe("canViewClientPages", () => {
  it("is the Portfolio's audience: never PM, Client, Guest or Team member", () => {
    expect((["ADMIN", "TPM", "PROGRAM_MANAGER"] as const).every(canViewClientPages)).toBe(true);
    expect((["PM", "CLIENT", "LIMITED", "TEAM_MEMBER"] as const).some(canViewClientPages)).toBe(false);
  });
});
