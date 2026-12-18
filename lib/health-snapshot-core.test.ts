import { describe, expect, it } from "vitest";
import { buildPortfolioRow, type ProjectWithPortfolioData } from "./portfolio-data";
import { snapshotSummary, snapshotValues, snapshotWeekOf } from "./health-snapshot-core";

describe("snapshotWeekOf", () => {
  it("is the Sunday that starts the week, in Dhaka time", () => {
    // Thursday 18:00 in Dhaka (UTC+6) is 12:00 UTC.
    expect(snapshotWeekOf(new Date("2026-12-17T12:00:00Z"))).toBe("2026-12-13");
    // Saturday 23:30 Dhaka is still that week...
    expect(snapshotWeekOf(new Date("2026-12-19T17:30:00Z"))).toBe("2026-12-13");
    // ...and Sunday 00:30 Dhaka (Saturday 18:30 UTC) starts the next one.
    expect(snapshotWeekOf(new Date("2026-12-19T18:30:00Z"))).toBe("2026-12-20");
    expect(snapshotWeekOf(new Date("2026-12-20T03:00:00Z"))).toBe("2026-12-20");
  });

  it("follows the given time zone", () => {
    // Saturday 20:00 UTC is Sunday in Dhaka but still Saturday in London.
    expect(snapshotWeekOf(new Date("2026-12-19T20:00:00Z"), "Asia/Dhaka")).toBe("2026-12-20");
    expect(snapshotWeekOf(new Date("2026-12-19T20:00:00Z"), "Europe/London")).toBe("2026-12-13");
  });

  it("crosses month and year ends", () => {
    expect(snapshotWeekOf(new Date("2027-01-01T06:00:00Z"))).toBe("2026-12-27");
  });
});

const TODAY = new Date("2026-12-17T12:00:00Z");
const daysFromToday = (n: number) => new Date(TODAY.getTime() + n * 86_400_000);

// Only the fields the Portfolio reads; cast because the full Prisma payload is huge.
function project(overrides: Record<string, unknown> = {}): ProjectWithPortfolioData {
  return {
    id: "p1",
    name: "Project",
    client: "Client",
    status: "ACTIVE",
    contractValue: 1000,
    updatedAt: TODAY,
    deletedAt: null,
    sprints: [],
    risks: [],
    checklistItems: [],
    milestones: [],
    memberships: [],
    dependencies: [],
    wbsTasks: [],
    engagements: [],
    ...overrides,
  } as unknown as ProjectWithPortfolioData;
}

describe("snapshotValues", () => {
  it("takes every figure from the Portfolio row, so the two never disagree", () => {
    const p = project({
      risks: [{ type: "Risk", status: "Open", probability: "High", impact: "High" }],
      checklistItems: [
        { type: "PM", stage: "Planning", status: "COMPLETED", plannedDate: daysFromToday(-30), isRecurring: false },
        { type: "PM", stage: "Planning", status: "NOT_STARTED", plannedDate: daysFromToday(-3), isRecurring: false },
        { type: "PM", stage: "Kickoff", status: "NOT_STARTED", plannedDate: daysFromToday(10), isRecurring: false },
        { type: "PM", stage: "Kickoff", status: "NOT_APPLICABLE", plannedDate: null, isRecurring: false },
      ],
      milestones: [{ name: "M1", status: "NOT_STARTED", plannedDate: daysFromToday(-5), forecastDate: null, actualDate: null, payment: null, ownerPerson: null }],
      dependencies: [
        { status: "Pending", priority: "High", expectedDate: daysFromToday(-2) },
        { status: "Pending", priority: "Low", expectedDate: daysFromToday(-1) },
        { status: "Pending", priority: "High", expectedDate: daysFromToday(5) },
      ],
      wbsTasks: [
        { storyPoints: 8, pctComplete: 0.5 },
        { storyPoints: 2, pctComplete: 1 },
      ],
    });

    const v = snapshotValues(p, TODAY);
    const { row } = buildPortfolioRow(p, TODAY);
    expect(v).toEqual({
      rag: row.rag,
      reasons: row.healthReasons,
      stage: row.stage,
      spi: row.latestSpi,
      effortIndex: row.effortIndex,
      governancePct: row.progress,
      deliveryPct: row.deliveryPct,
      openHighRisks: row.openHighRisks,
      overdueMilestones: 1,
      overdueDependencies: 2,
      overdueChecklistItems: 1,
    });
    expect(v.rag).toBe("RED");
    expect(v.reasons[0]).toMatch(/high risk/);
    expect(v.stage).toBe("Planning");
    expect(v.governancePct).toBeCloseTo(1 / 3);
    expect(v.deliveryPct).toBeCloseTo(6 / 10);
    expect(v.openHighRisks).toBe(1);
  });

  it("an empty project has no data yet, not a 0% failure", () => {
    const v = snapshotValues(project(), TODAY);
    expect(v.rag).toBe("NONE");
    expect(v.spi).toBeNull();
    expect(v.deliveryPct).toBeNull();
    expect(v.reasons).toEqual([]);
  });
});

describe("snapshotSummary", () => {
  it("counts each health label", () => {
    expect(snapshotSummary("2026-12-13", ["GREEN", "GREEN", "RED", "NONE"])).toBe(
      "Saved health for 4 active projects, week of 2026-12-13: 2 Healthy, 0 At Risk, 1 Critical, 1 No data yet."
    );
    expect(snapshotSummary("2026-12-13", ["AMBER"])).toBe("Saved health for 1 active project, week of 2026-12-13: 0 Healthy, 1 At Risk, 0 Critical, 0 No data yet.");
    expect(snapshotSummary("2026-12-13", [])).toBe("No active projects to snapshot (week of 2026-12-13).");
  });
});
