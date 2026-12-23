import { describe, expect, it } from "vitest";
import { canViewPresales, canWritePresales, closeCountdownLabel, closingWithin, dealFlags, summarizePipeline, STAGE_WIN_PROBABILITY, type PipelineDeal } from "./presales-pipeline";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

// Not the default 122, so a test fails if the rate passed in is ignored.
const RATE = 110;

const today = new Date("2026-10-14T09:00:00Z");
const daysAgo = (n: number) => new Date(today.getTime() - n * 86_400_000);

function deal(overrides: Partial<PipelineDeal> = {}): PipelineDeal {
  return {
    outcome: "OPEN",
    stage: "PROPOSAL",
    estimatedValue: 10_000,
    estimatedValueCurrency: "USD",
    expectedCloseDate: new Date("2026-11-01T00:00:00Z"),
    updatedAt: daysAgo(1),
    onHold: false,
    deletedAt: null,
    openActionCount: 1,
    ...overrides,
  };
}

describe("dealFlags", () => {
  it("a healthy open deal needs no attention", () => {
    const f = dealFlags(deal(), today);
    expect(f).toMatchObject({ closeOverdue: false, stale: false, noNextStep: false, needsAttention: false, closeInDays: 18, idleDays: 1 });
  });

  it("flags a close date in the past, by calendar day", () => {
    const f = dealFlags(deal({ expectedCloseDate: new Date("2026-10-09T00:00:00Z") }), today);
    expect(f.closeInDays).toBe(-5);
    expect(f.closeOverdue).toBe(true);
    expect(f.needsAttention).toBe(true);
    expect(dealFlags(deal({ expectedCloseDate: new Date("2026-10-14T00:00:00Z") }), today).closeOverdue).toBe(false);
  });

  it("stale only after more than PRESALES_STALE_DAYS idle, and never while on hold", () => {
    expect(dealFlags(deal({ updatedAt: daysAgo(10) }), today).stale).toBe(false);
    expect(dealFlags(deal({ updatedAt: daysAgo(12) }), today).stale).toBe(true);
    expect(dealFlags(deal({ updatedAt: daysAgo(12), onHold: true }), today).stale).toBe(false);
  });

  it("flags an open deal with no open action item as having no next step", () => {
    expect(dealFlags(deal({ openActionCount: 0 }), today).noNextStep).toBe(true);
    expect(dealFlags(deal({ openActionCount: 0, onHold: true }), today).noNextStep).toBe(false);
  });

  it("closed or deleted deals never need attention", () => {
    const old = { updatedAt: daysAgo(40), expectedCloseDate: daysAgo(30), openActionCount: 0 };
    expect(dealFlags(deal({ ...old, outcome: "WON" }), today).needsAttention).toBe(false);
    expect(dealFlags(deal({ ...old, outcome: "LOST" }), today).needsAttention).toBe(false);
    expect(dealFlags(deal({ ...old, deletedAt: daysAgo(1) }), today).needsAttention).toBe(false);
  });
});

describe("summarizePipeline", () => {
  it("weights open value by stage probability and normalizes BDT to USD at the given rate", () => {
    const s = summarizePipeline(
      [
        deal({ stage: "LEAD", estimatedValue: 20_000 }),
        deal({ stage: "NEGOTIATION", estimatedValue: 10_000 * RATE, estimatedValueCurrency: "BDT" }),
      ],
      RATE,
      today
    );
    expect(s.openCount).toBe(2);
    expect(s.openValueUsd).toBeCloseTo(30_000);
    expect(s.weightedValueUsd).toBeCloseTo(20_000 * STAGE_WIN_PROBABILITY.LEAD + 10_000 * STAGE_WIN_PROBABILITY.NEGOTIATION);
    expect(s.byStage.LEAD).toEqual({ count: 1, valueUsd: 20_000 });
    expect(s.byStage.NEGOTIATION.count).toBe(1);
    expect(s.byStage.PROPOSAL.count).toBe(0);
  });

  it("counts closing-soon, attention, won/lost, and win rate; skips deleted", () => {
    const s = summarizePipeline(
      [
        deal({ expectedCloseDate: new Date("2026-10-20T00:00:00Z") }), // closing soon
        deal({ expectedCloseDate: new Date("2026-10-09T00:00:00Z"), updatedAt: daysAgo(12), openActionCount: 0 }), // overdue + stale + no next step
        deal({ outcome: "WON", estimatedValue: 5_000 }),
        deal({ outcome: "LOST" }),
        deal({ outcome: "LOST" }),
        deal({ deletedAt: daysAgo(1) }),
      ],
      RATE,
      today
    );
    expect(s.openCount).toBe(2);
    expect(s.closingSoonCount).toBe(1);
    expect(s.attentionCount).toBe(1);
    expect([s.overdueCount, s.staleCount, s.noNextStepCount]).toEqual([1, 1, 1]);
    expect(s.wonCount).toBe(1);
    expect(s.wonValueUsd).toBe(5_000);
    expect(s.lostCount).toBe(2);
    expect(s.winRate).toBeCloseTo(1 / 3);
  });

  it("win rate is null until something has closed", () => {
    expect(summarizePipeline([deal()], RATE, today).winRate).toBeNull();
  });
});

describe("closeCountdownLabel", () => {
  it("reads naturally on both sides of the date", () => {
    expect(closeCountdownLabel(null)).toBeNull();
    expect(closeCountdownLabel(0)).toBe("closes today");
    expect(closeCountdownLabel(1)).toBe("closes tomorrow");
    expect(closeCountdownLabel(9)).toBe("in 9 days");
    expect(closeCountdownLabel(-1)).toBe("1 day overdue");
    expect(closeCountdownLabel(-5)).toBe("5 days overdue");
  });
});

describe("closingWithin", () => {
  const on = (iso: string) => new Date(`${iso}T00:00:00Z`);
  it("counts open deals closing from today to 90 days ahead, weighted by stage", () => {
    const w = closingWithin(
      [
        deal({ expectedCloseDate: on("2026-10-14"), stage: "NEGOTIATION" }), // today
        deal({ expectedCloseDate: on("2027-01-12"), stage: "LEAD", estimatedValue: 20_000 }), // day 90
        deal({ expectedCloseDate: on("2027-01-13") }), // day 91: outside
        deal({ expectedCloseDate: on("2026-10-13"), estimatedValue: 5_000 }), // yesterday: past due
        deal({ expectedCloseDate: null }),
        deal({ expectedCloseDate: on("2026-11-01"), outcome: "WON" }),
        deal({ expectedCloseDate: on("2026-11-01"), deletedAt: today }),
      ],
      RATE,
      today
    );
    expect(w).toMatchObject({ count: 2, valueUsd: 30_000, weightedUsd: 10_000 * 0.75 + 20_000 * 0.1, pastDueCount: 1, pastDueValueUsd: 5_000, noDateCount: 1 });
    expect(w.deals.map((d) => [d.closeInDays, d.weightedUsd])).toEqual([
      [0, 7_500],
      [90, 2_000],
    ]);
  });
  it("converts BDT at the given rate, includes deals on hold, and sorts soonest then largest", () => {
    const w = closingWithin(
      [
        deal({ expectedCloseDate: on("2026-11-01"), estimatedValue: 1_000 }),
        deal({ expectedCloseDate: on("2026-11-01"), estimatedValue: 110_000 * 3, estimatedValueCurrency: "BDT", onHold: true }),
        deal({ expectedCloseDate: on("2026-10-20"), estimatedValue: null }),
      ],
      RATE,
      today
    );
    expect(w.deals.map((d) => d.valueUsd)).toEqual([0, 3_000, 1_000]);
    expect(w.valueUsd).toBe(4_000);
  });
});

describe("canViewPresales", () => {
  it("lets the deal team and leadership in, never clients, guests or team members", () => {
    expect((["ADMIN", "PM", "TPM", "PROGRAM_MANAGER"] as const).map((r) => asRole(r)).every(canViewPresales)).toBe(true);
    expect((["CLIENT", "LIMITED", "TEAM_MEMBER"] as const).map((r) => asRole(r)).some(canViewPresales)).toBe(false);
  });
});

describe("canWritePresales", () => {
  it("lets Super Admin, Admin and PM add and work deals; Management only reads", () => {
    expect((["ADMIN", "TPM", "PM"] as const).map((r) => asRole(r)).every(canWritePresales)).toBe(true);
    expect((["PROGRAM_MANAGER", "CLIENT", "LIMITED", "TEAM_MEMBER"] as const).map((r) => asRole(r)).some(canWritePresales)).toBe(false);
  });
});
