import { describe, expect, it } from "vitest";
import type { PresalesStage } from "@prisma/client";
import {
  completedStays,
  dealAgeing,
  dealTimeline,
  enteredCurrentStage,
  forecastByMonth,
  funnel,
  furthestStage,
  headline,
  lostReasons,
  parsePeriod,
  periodStart,
  timeInStage,
  valueBy,
  winRateOverTime,
  type DashboardDeal,
  type StageChange,
} from "@/lib/presales-dashboard";

const D = (s: string) => new Date(`${s}T00:00:00Z`);
const label = (s: PresalesStage) => s.charAt(0) + s.slice(1).toLowerCase();
const today = D("2026-12-18");

function deal(over: Partial<DashboardDeal> = {}): DashboardDeal {
  return {
    id: "d",
    name: "Deal",
    client: null,
    stage: "LEAD",
    outcome: "OPEN",
    onHold: false,
    valueUsd: 1000,
    expectedCloseDate: null,
    createdAt: D("2026-10-01"),
    closedAt: null,
    lostReasonCategory: null,
    source: null,
    leadType: null,
    practiceArea: null,
    industry: null,
    ownerName: null,
    forecastCategory: null,
    changes: [],
    ...over,
  };
}
const created = (at: string, stage: PresalesStage = "LEAD"): StageChange => ({ at: D(at), fromStage: null, toStage: stage, fromOutcome: null, toOutcome: "OPEN", fromOnHold: null, toOnHold: false });
const move = (at: string, from: PresalesStage, to: PresalesStage): StageChange => ({ at: D(at), fromStage: from, toStage: to, fromOutcome: "OPEN", toOutcome: "OPEN", fromOnHold: false, toOnHold: false });
const close = (at: string, stage: PresalesStage, outcome: "WON" | "LOST"): StageChange => ({ at: D(at), fromStage: stage, toStage: stage, fromOutcome: "OPEN", toOutcome: outcome, fromOnHold: false, toOnHold: false });
const hold = (at: string, stage: PresalesStage, on: boolean): StageChange => ({ at: D(at), fromStage: stage, toStage: stage, fromOutcome: "OPEN", toOutcome: "OPEN", fromOnHold: !on, toOnHold: on });

describe("period", () => {
  it("starts on the 1st of the month, months back including this one", () => {
    expect(periodStart("12m", today)?.toISOString().slice(0, 10)).toBe("2026-01-01");
    expect(periodStart("6m", today)?.toISOString().slice(0, 10)).toBe("2026-07-01");
    expect(periodStart("all", today)).toBeNull();
    expect(parsePeriod("bogus")).toBe("12m");
  });
});

describe("stage history", () => {
  it("rebuilds the states from the creation row", () => {
    const d = deal({ stage: "PROPOSAL", changes: [created("2026-10-01"), move("2026-10-11", "LEAD", "PROPOSAL")] });
    expect(dealTimeline(d).map((s) => s.stage)).toEqual(["LEAD", "PROPOSAL"]);
    expect(enteredCurrentStage(d).toISOString().slice(0, 10)).toBe("2026-10-11");
  });
  it("starts at createdAt when the history has no creation row (rebuilt from the audit log)", () => {
    const d = deal({ stage: "QUALIFYING", createdAt: D("2026-09-01"), changes: [move("2026-09-21", "LEAD", "QUALIFYING")] });
    expect(dealTimeline(d).map((s) => [s.at.toISOString().slice(0, 10), s.stage])).toEqual([
      ["2026-09-01", "LEAD"],
      ["2026-09-21", "QUALIFYING"],
    ]);
  });
  it("counts the furthest stage, even after moving back", () => {
    expect(furthestStage(deal({ stage: "QUALIFYING", changes: [created("2026-10-01", "PROPOSAL"), move("2026-10-05", "PROPOSAL", "QUALIFYING")] }))).toBe("PROPOSAL");
  });
  it("measures finished stays, leaving out time on hold", () => {
    const d = deal({
      stage: "PROPOSAL",
      outcome: "WON",
      changes: [created("2026-10-01"), move("2026-10-11", "LEAD", "PROPOSAL"), hold("2026-10-15", "PROPOSAL", true), hold("2026-10-25", "PROPOSAL", false), close("2026-10-31", "PROPOSAL", "WON")],
    });
    expect(completedStays(d).map((s) => [s.stage, s.days])).toEqual([
      ["LEAD", 10],
      ["PROPOSAL", 10], // 4 days, 10 on hold left out, then 6
    ]);
  });
  it("leaves out the stage a deal is still in", () => {
    expect(completedStays(deal({ stage: "PROPOSAL", changes: [created("2026-10-01"), move("2026-10-11", "LEAD", "PROPOSAL")] })).map((s) => s.stage)).toEqual(["LEAD"]);
  });
});

describe("funnel", () => {
  it("counts deals created in the period that reached each stage, and the conversion between steps", () => {
    const deals = [
      deal({ id: "a", stage: "LEAD" }),
      deal({ id: "b", stage: "QUALIFYING", outcome: "LOST", changes: [created("2026-10-01"), move("2026-10-05", "LEAD", "QUALIFYING"), close("2026-10-09", "QUALIFYING", "LOST")] }),
      deal({ id: "c", stage: "PROPOSAL", outcome: "WON", changes: [created("2026-10-01", "PROPOSAL"), close("2026-11-01", "PROPOSAL", "WON")] }),
      deal({ id: "d", stage: "NEGOTIATION" }),
      deal({ id: "old", createdAt: D("2025-01-01"), stage: "NEGOTIATION" }),
    ];
    const f = funnel(deals, periodStart("12m", today), label);
    expect(f.map((s) => [s.key, s.reached, s.conversion === null ? null : Math.round(s.conversion * 100), s.lostHere])).toEqual([
      ["LEAD", 4, null, 0],
      ["QUALIFYING", 3, 75, 1],
      ["PROPOSAL", 2, 67, 0],
      ["NEGOTIATION", 1, 50, 0],
      ["WON", 1, 100, 0],
    ]);
  });
});

describe("valueBy", () => {
  it("groups open deals, ignoring case and spacing, named by the spelling used most", () => {
    const deals = [
      deal({ client: "Acme", valueUsd: 100, stage: "PROPOSAL" }),
      deal({ client: "acme ", valueUsd: 200, stage: "LEAD" }),
      deal({ client: "Acme", valueUsd: 50 }),
      deal({ client: "Beta", valueUsd: 500 }),
      deal({ client: null, valueUsd: 10 }),
      deal({ client: "Gone", valueUsd: 999, outcome: "LOST" }),
    ];
    expect(valueBy(deals, "client", label)).toEqual([
      { key: "beta", label: "Beta", count: 1, valueUsd: 500, weightedUsd: 50 },
      { key: "acme", label: "Acme", count: 3, valueUsd: 350, weightedUsd: 50 + 20 + 5 },
      { key: "", label: "Not set", count: 1, valueUsd: 10, weightedUsd: 1 },
    ]);
  });
  it("names a tied group by the spelling with capitals", () => {
    const deals = [deal({ practiceArea: "xr" }), deal({ practiceArea: "XR" }), deal({ client: "acme" }), deal({ client: "Acme" })];
    expect(valueBy(deals, "practiceArea", label)[0].label).toBe("XR");
    expect(valueBy(deals, "client", label)[0].label).toBe("Acme");
  });
  it("keeps stages in order, including empty ones", () => {
    expect(valueBy([deal({ stage: "PROPOSAL" })], "stage", label).map((r) => [r.key, r.count])).toEqual([
      ["LEAD", 0],
      ["QUALIFYING", 0],
      ["PROPOSAL", 1],
      ["NEGOTIATION", 0],
    ]);
  });
  it("folds everything past the top 6 into Other", () => {
    const deals = Array.from({ length: 9 }, (_, i) => deal({ industry: `Ind ${i}`, valueUsd: 100 - i }));
    const rows = valueBy(deals, "industry", label);
    expect(rows).toHaveLength(7);
    expect(rows[6]).toMatchObject({ label: "Other (3)", count: 3, valueUsd: 94 + 93 + 92 });
  });
});

describe("win rate, lost reasons, headline", () => {
  const deals = [
    deal({ outcome: "WON", valueUsd: 3000, createdAt: D("2026-09-01"), closedAt: D("2026-10-01") }),
    deal({ outcome: "WON", valueUsd: 1000, createdAt: D("2026-11-01"), closedAt: D("2026-11-11") }),
    deal({ outcome: "LOST", lostReasonCategory: "PRICE", valueUsd: 500, createdAt: D("2026-10-01"), closedAt: D("2026-11-05") }),
    deal({ outcome: "LOST", lostReasonCategory: "PRICE", valueUsd: 700, closedAt: D("2026-12-01") }),
    deal({ outcome: "LOST", lostReasonCategory: null, valueUsd: 100, closedAt: D("2026-12-02") }),
    deal({ outcome: "LOST", lostReasonCategory: "SCOPE", valueUsd: 100, closedAt: D("2024-01-01") }),
    deal({ outcome: "WON", closedAt: null }),
    deal({ outcome: "OPEN", valueUsd: 2000 }),
  ];
  const start = periodStart("6m", today);
  it("buckets closed deals by month", () => {
    const b = winRateOverTime(deals, start, today);
    expect(b.map((x) => [x.label, x.won, x.lost])).toEqual([
      ["Jul 26", 0, 0],
      ["Aug 26", 0, 0],
      ["Sep 26", 0, 0],
      ["Oct 26", 1, 0],
      ["Nov 26", 1, 1],
      ["Dec 26", 0, 2],
    ]);
    expect(b[4].winRate).toBe(0.5);
    expect(b[0].winRate).toBeNull();
  });
  it("uses quarters for long periods", () => {
    expect(winRateOverTime(deals, null, today)[0].label).toBe("Q1 2024");
  });
  it("lists lost reasons by count, not recorded last", () => {
    expect(lostReasons(deals, start).map((r) => [r.label, r.count, r.valueUsd])).toEqual([
      ["Price", 2, 1200],
      ["Not recorded", 1, 100],
    ]);
  });
  it("sums up the period", () => {
    const h = headline(deals, start);
    expect(h).toMatchObject({ wonCount: 2, lostCount: 3, winRate: 0.4, avgWonUsd: 2000, avgOpenUsd: 2000, cycleDaysAvg: 20, cycleDaysMedian: 20, closedWithoutDate: 1 });
    expect(h.lostCycleDaysAvg).toBeCloseTo((35 + 61 + 62) / 3);
  });
});

describe("timeInStage", () => {
  it("averages finished stays that ended in the period", () => {
    const deals = [
      deal({ stage: "QUALIFYING", changes: [created("2026-10-01"), move("2026-10-05", "LEAD", "QUALIFYING")] }),
      deal({ stage: "QUALIFYING", changes: [created("2026-10-01"), move("2026-10-11", "LEAD", "QUALIFYING")] }),
      deal({ stage: "QUALIFYING", changes: [created("2025-01-01"), move("2025-02-01", "LEAD", "QUALIFYING")] }),
    ];
    const t = timeInStage(deals, periodStart("12m", today), label);
    expect(t[0]).toMatchObject({ stage: "LEAD", avgDays: 7, medianDays: 7, stays: 2 });
    expect(t[1]).toMatchObject({ stage: "QUALIFYING", avgDays: null, stays: 0 });
  });
});

describe("forecastByMonth", () => {
  it("splits open deals by close month and forecast, with past due, later and no date", () => {
    const deals = [
      deal({ expectedCloseDate: D("2026-11-20"), forecastCategory: "COMMIT", valueUsd: 100 }),
      deal({ expectedCloseDate: D("2026-12-05"), forecastCategory: "COMMIT", valueUsd: 200, stage: "NEGOTIATION" }),
      deal({ expectedCloseDate: D("2026-12-28"), forecastCategory: null, valueUsd: 50 }),
      deal({ expectedCloseDate: D("2027-02-01"), forecastCategory: "PIPELINE", valueUsd: 70 }),
      deal({ expectedCloseDate: D("2027-09-01"), forecastCategory: "BEST_CASE", valueUsd: 30 }),
      deal({ expectedCloseDate: D("2027-01-10"), outcome: "WON", valueUsd: 999 }),
    ];
    const f = forecastByMonth(deals, today);
    expect(f.map((b) => b.label)).toEqual(["Past due", "Dec 26", "Jan 27", "Feb 27", "Mar 27", "Apr 27", "May 27", "Later"]);
    expect(f[1]).toMatchObject({ count: 2, COMMIT: 200, NONE: 50, weightedUsd: 150 + 5 });
    expect(f[3]).toMatchObject({ PIPELINE: 70 });
    expect(f[7]).toMatchObject({ BEST_CASE: 30 });
  });
});

describe("dealAgeing", () => {
  it("lists open deals by days in their current stage and flags stuck ones, but not on hold", () => {
    const rows = dealAgeing(
      [
        deal({ id: "new", changes: [created("2026-12-10")] }),
        deal({ id: "stuck", stage: "PROPOSAL", changes: [created("2026-09-01"), move("2026-10-01", "LEAD", "PROPOSAL")] }),
        deal({ id: "held", onHold: true, changes: [created("2026-08-01")] }),
        deal({ id: "won", outcome: "WON" }),
      ],
      today
    );
    expect(rows.map((r) => [r.id, r.daysInStage, r.stuck])).toEqual([
      ["held", 139, false],
      ["stuck", 78, true],
      ["new", 8, false],
    ]);
  });
});
