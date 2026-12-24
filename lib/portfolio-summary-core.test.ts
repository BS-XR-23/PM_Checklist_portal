import { describe, expect, it } from "vitest";
import {
  buildSummaryReport,
  lastDay,
  periodQuery,
  summaryFileName,
  summaryPeriod,
  summarySections,
  summarySheets,
  type SummaryInput,
  type SummaryMilestone,
  type SummaryProject,
} from "./portfolio-summary-core";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const TODAY = "2026-12-22";

describe("summaryPeriod", () => {
  it("defaults to this month, against last month, and knows it hasn't ended", () => {
    const p = summaryPeriod({}, TODAY);
    expect(p).toMatchObject({ key: "month", label: "December 2026", range: { from: "2026-12-01", to: "2027-01-01" }, prev: { from: "2026-11-01", to: "2026-12-01" }, prevLabel: "November 2026", current: true });
    expect(p.error).toBeUndefined();
  });
  it("ignores an unknown period", () => expect(summaryPeriod({ period: "decade" }, TODAY).key).toBe("month"));
  it("rolls last month and the one before over the year", () => {
    const p = summaryPeriod({ period: "last-month" }, "2027-01-10");
    expect(p).toMatchObject({ label: "December 2026", range: { from: "2026-12-01", to: "2027-01-01" }, prevLabel: "November 2026", current: false });
    expect(summaryPeriod({ period: "month" }, "2027-01-10")).toMatchObject({ label: "January 2027", prevLabel: "December 2026", prev: { from: "2026-12-01", to: "2027-01-01" } });
  });
  it("gives quarters, rolling back over the year", () => {
    expect(summaryPeriod({ period: "quarter" }, TODAY)).toMatchObject({ label: "Q4 2026 (Oct–Dec)", range: { from: "2026-10-01", to: "2027-01-01" }, prevLabel: "Q3 2026 (Jul–Sep)", current: true });
    expect(summaryPeriod({ period: "last-quarter" }, "2027-02-03")).toMatchObject({ label: "Q4 2026 (Oct–Dec)", prev: { from: "2026-07-01", to: "2026-10-01" }, current: false });
    expect(summaryPeriod({ period: "last-quarter" }, "2027-04-01")).toMatchObject({ label: "Q1 2027 (Jan–Mar)", prevLabel: "Q4 2026 (Oct–Dec)" });
  });
  it("takes a custom range with an inclusive end, compared with the same number of days before", () => {
    const p = summaryPeriod({ period: "custom", from: "2026-11-15", to: "2026-12-14" }, TODAY);
    expect(p).toMatchObject({ key: "custom", label: "15 Nov – 14 Dec 2026", range: { from: "2026-11-15", to: "2026-12-15" }, prev: { from: "2026-10-16", to: "2026-11-15" }, prevLabel: "the 30 days before", current: false });
    expect(summaryPeriod({ period: "custom", from: "2025-12-20", to: "2026-01-05" }, TODAY).label).toBe("20 Dec 2025 – 5 Jan 2026");
    expect(summaryPeriod({ period: "custom", from: "2026-12-22", to: "2026-12-22" }, TODAY)).toMatchObject({ prevLabel: "the 1 day before", current: true });
  });
  it("falls back to this month, saying why, for a custom range that doesn't make sense", () => {
    for (const [q, error] of [
      [{ period: "custom" }, "Pick a start and an end date for a custom range."],
      [{ period: "custom", from: "2026-02-30", to: "2026-03-10" }, "Pick a start and an end date for a custom range."],
      [{ period: "custom", from: "12/01/2026", to: "2026-12-10" }, "Pick a start and an end date for a custom range."],
      [{ period: "custom", from: "2026-12-10", to: "2026-12-01" }, "The end date is before the start date."],
      [{ period: "custom", from: "2025-01-01", to: "2026-01-05" }, "A custom range can be at most 366 days."],
    ] as const) {
      const p = summaryPeriod(q, TODAY);
      expect(p.key).toBe("month");
      expect(p.label).toBe("December 2026");
      expect(p.error).toBe(error);
    }
    expect(summaryPeriod({ period: "custom", from: "2026-01-01", to: "2027-01-01" }, TODAY).error).toBeUndefined(); // 366 days
  });
  it("builds links and file names from the period", () => {
    expect(periodQuery(summaryPeriod({}, TODAY))).toBe("");
    expect(periodQuery(summaryPeriod({ period: "last-quarter" }, TODAY))).toBe("?period=last-quarter");
    const custom = summaryPeriod({ period: "custom", from: "2026-11-15", to: "2026-12-14" }, TODAY);
    expect(periodQuery(custom)).toBe("?period=custom&from=2026-11-15&to=2026-12-14");
    expect(lastDay(custom.range)).toBe("2026-12-14");
    expect(summaryFileName(summaryPeriod({}, TODAY))).toBe("Portfolio_Summary_2026-12-01_to_2026-12-31.xlsx");
  });
});

// --- The report --------------------------------------------------------------

const ms = (name: string, o: Partial<SummaryMilestone> = {}): SummaryMilestone => ({ name, status: "NOT_STARTED", plannedDate: null, forecastDate: null, actualDate: null, payment: null, ...o });
const project = (id: string, o: Partial<SummaryProject> = {}): SummaryProject => ({
  id,
  name: `Project ${id}`,
  active: true,
  startDate: null,
  endDate: null,
  contractValue: 0,
  rag: "GREEN",
  reasons: [],
  governancePct: 0.5,
  milestones: [],
  ...o,
});
const input = (o: Partial<SummaryInput> = {}, q: { period?: string } = {}, today = TODAY): SummaryInput => ({
  period: summaryPeriod(q, today),
  todayYmd: today,
  projects: [],
  snapshots: [],
  releases: [],
  risks: [],
  actions: [],
  reviews: [],
  presales: null,
  ...o,
});

describe("buildSummaryReport: headline", () => {
  it("counts active projects, starts and ends, and today's health while the period runs", () => {
    const r = buildSummaryReport(
      input({
        projects: [
          project("a", { startDate: d("2026-12-03"), rag: "RED", reasons: ["Late milestone"] }),
          project("b", { startDate: d("2026-11-20"), endDate: d("2026-12-31"), rag: "AMBER" }),
          project("c", { active: false, startDate: d("2026-12-01"), endDate: d("2026-12-15"), rag: "GREEN" }),
        ],
        snapshots: [
          { projectId: "a", weekOf: "2026-11-22", rag: "AMBER", reasons: [], governancePct: 0.4 },
          { projectId: "a", weekOf: "2026-11-08", rag: "GREEN", reasons: [], governancePct: 0.3 },
          { projectId: "b", weekOf: "2026-11-29", rag: "AMBER", reasons: [], governancePct: 0.6 },
        ],
      })
    );
    expect(r.headline).toEqual({
      activeProjects: 2,
      started: { now: 2, before: 1 },
      plannedToEnd: 2,
      health: { GREEN: 0, AMBER: 1, RED: 1, NONE: 0 },
      healthBefore: { GREEN: 0, AMBER: 2, RED: 0, NONE: 0 },
      unknownBefore: 0,
    });
    // Got worse: a went from its last November snapshot (Amber) to Red; b stayed Amber.
    expect(r.attention).toEqual([{ projectId: "a", name: "Project a", from: "AMBER", to: "RED", reasons: ["Late milestone"] }]);
    expect(r.risk.governance.now).toBeCloseTo(0.5);
    expect(r.risk.governance.before).toBeCloseTo(0.5); // (0.4 + 0.6) / 2
  });

  it("takes a past period's health from its last snapshot, and says when there's nothing to compare", () => {
    const r = buildSummaryReport(
      input(
        {
          projects: [project("a", { rag: "RED" }), project("b", { rag: "RED" })],
          snapshots: [
            { projectId: "a", weekOf: "2026-11-01", rag: "RED", reasons: [], governancePct: 0.2 },
            { projectId: "a", weekOf: "2026-11-29", rag: "GREEN", reasons: [], governancePct: 0.8 },
          ],
        },
        { period: "last-month" }
      )
    );
    expect(r.headline.health).toEqual({ GREEN: 1, AMBER: 0, RED: 0, NONE: 0 }); // b has no November snapshot
    expect(r.headline.healthBefore).toBeNull();
    expect(r.headline.unknownBefore).toBe(2);
    expect(r.risk.governance).toEqual({ now: 0.8, before: null });
    expect(r.attention).toEqual([]);
  });

  it("compares governance over the projects with a figure in both periods", () => {
    const r = buildSummaryReport(
      input({
        projects: [project("a", { governancePct: 0.9 }), project("b", { governancePct: 0.1 })],
        snapshots: [{ projectId: "a", weekOf: "2026-11-29", rag: "GREEN", reasons: [], governancePct: 0.5 }],
      })
    );
    expect(r.risk.governance).toEqual({ now: 0.9, before: 0.5 }); // b has no November figure
  });

  it("lists the projects that got worse, Critical first, then by name", () => {
    const snap = (projectId: string, rag: "GREEN" | "AMBER") => ({ projectId, weekOf: "2026-11-29", rag, reasons: [], governancePct: 0 });
    const r = buildSummaryReport(
      input({
        projects: [project("z", { name: "Zeta", rag: "AMBER" }), project("y", { name: "Yew", rag: "RED" }), project("x", { name: "Xi", rag: "RED" }), project("n", { rag: "NONE" }), project("g", { rag: "GREEN" })],
        snapshots: [snap("z", "GREEN"), snap("y", "AMBER"), snap("x", "GREEN"), snap("n", "GREEN"), snap("g", "AMBER")],
      })
    );
    expect(r.attention.map((a) => a.name)).toEqual(["Xi", "Yew", "Zeta"]); // "No data yet" isn't worse; g got better
  });
});

describe("buildSummaryReport: delivery", () => {
  it("counts milestones by planned date: on time, late, missed, still to come, re-forecast", () => {
    const r = buildSummaryReport(
      input({
        projects: [
          project("a", {
            milestones: [
              ms("On time", { status: "COMPLETED", plannedDate: d("2026-12-05"), actualDate: d("2026-12-05") }),
              ms("Late", { status: "COMPLETED", plannedDate: d("2026-12-05"), actualDate: d("2026-12-09") }),
              ms("Missed", { plannedDate: d("2026-12-10"), forecastDate: d("2027-01-15") }),
              ms("Due today", { plannedDate: d("2026-12-22") }),
              ms("Later", { plannedDate: d("2026-12-28") }),
              ms("Not applicable", { status: "NOT_APPLICABLE", plannedDate: d("2026-12-03") }),
              ms("Last month, missed", { plannedDate: d("2026-11-10") }),
              ms("Last month, done", { status: "COMPLETED", plannedDate: d("2026-11-12"), actualDate: d("2026-11-11") }),
              ms("Only a forecast", { forecastDate: d("2026-12-30") }),
            ],
          }),
        ],
      })
    );
    expect(r.delivery).toMatchObject({
      due: { now: 6, before: 2 },
      met: { now: 1, before: 1 },
      late: { now: 1, before: 0 },
      missed: { now: 1, before: 1 },
      stillToCome: 3,
      reforecast: 1,
    });
  });

  it("counts deployed releases and production ones, and lists what's coming up on active projects", () => {
    const r = buildSummaryReport(
      input({
        projects: [
          project("a", { milestones: [ms("Beta", { plannedDate: d("2027-01-10") }), ms("Too far", { plannedDate: d("2027-01-30") }), ms("Done", { status: "COMPLETED", plannedDate: d("2026-12-30") })] }),
          project("b", { active: false, milestones: [ms("Archived", { plannedDate: d("2026-12-30") })] }),
          project("c", { milestones: [ms("Moved", { plannedDate: d("2026-12-10"), forecastDate: d("2026-12-24") })] }),
        ],
        releases: [
          { projectId: "a", releaseDate: d("2026-12-02"), type: "PRODUCTION", deploymentStatus: "Deployed" },
          { projectId: "a", releaseDate: d("2026-12-03"), type: "STAGING", deploymentStatus: "Deployed" },
          { projectId: "a", releaseDate: d("2026-12-04"), type: "PRODUCTION", deploymentStatus: "Failed" },
          { projectId: "a", releaseDate: d("2026-11-04"), type: "PRODUCTION", deploymentStatus: "Deployed" },
        ],
      })
    );
    expect(r.delivery.releases).toEqual({ now: 2, before: 1 });
    expect(r.delivery.productionReleases).toEqual({ now: 1, before: 1 });
    expect(r.delivery.comingUp).toEqual([
      { projectId: "c", projectName: "Project c", name: "Moved", date: "2026-12-24" },
      { projectId: "a", projectName: "Project a", name: "Beta", date: "2027-01-10" },
    ]);
  });
});

describe("buildSummaryReport: money", () => {
  it("sums tranches planned, earned and invoiced in the period, and what's ready or awaiting payment today", () => {
    const pay = (paymentPct: number, invoiceStatus = "Not Invoiced") => ({ paymentPct, invoiceStatus });
    const r = buildSummaryReport(
      input({
        projects: [
          project("a", {
            contractValue: 10_000,
            milestones: [
              ms("Kick-off", { status: "COMPLETED", plannedDate: d("2026-11-20"), actualDate: d("2026-12-02"), payment: pay(0.1, "Paid") }),
              ms("Design", { status: "COMPLETED", plannedDate: d("2026-12-10"), actualDate: d("2026-12-12"), payment: pay(0.2) }),
              ms("Build", { plannedDate: d("2026-12-20"), payment: pay(0.3) }),
              ms("Old invoice", { status: "COMPLETED", plannedDate: d("2026-10-01"), actualDate: d("2026-10-01"), payment: pay(0.15, "Invoiced") }),
              ms("No payment", { status: "COMPLETED", plannedDate: d("2026-12-01"), actualDate: d("2026-12-01") }),
            ],
          }),
          project("z", { active: false, contractValue: 5_000, milestones: [ms("Archived", { status: "COMPLETED", plannedDate: d("2026-12-01"), actualDate: d("2026-12-01"), payment: pay(1) })] }),
        ],
      })
    );
    expect(r.money).toEqual({
      planned: { now: 2_000 + 3_000 + 5_000, before: 1_000 },
      earned: { now: 1_000 + 2_000 + 5_000, before: 0 },
      earnedInvoiced: 1_000,
      invoiced: { now: 0, before: 0 }, // no invoice dates on these payments
      collected: { now: 0, before: 0 },
      undated: { invoiced: 2, paid: 1 },
      readyToInvoice: { amount: 2_000, count: 1 }, // active projects only
      awaitingPayment: 1_500,
    });
  });

  it("counts invoiced and collected by the payment's own dates, archived projects too", () => {
    const pay = (paymentPct: number, invoiceStatus: string, invoicedAt: string | null, paidAt: string | null = null) => ({
      paymentPct,
      invoiceStatus,
      invoicedAt: invoicedAt ? d(invoicedAt) : null,
      paidAt: paidAt ? d(paidAt) : null,
    });
    const r = buildSummaryReport(
      input({
        projects: [
          project("a", {
            contractValue: 10_000,
            milestones: [
              // Invoiced last month, paid this month: invoiced before, collected now.
              ms("Kick-off", { status: "COMPLETED", actualDate: d("2026-11-10"), payment: pay(0.1, "Paid", "2026-11-12", "2026-12-05") }),
              // Invoiced this month, not paid yet.
              ms("Design", { status: "COMPLETED", actualDate: d("2026-12-01"), payment: pay(0.2, "Invoiced", "2026-12-03") }),
              // Billed with no dates (before the portal kept them): in neither figure.
              ms("Legacy", { status: "COMPLETED", actualDate: d("2026-09-01"), payment: pay(0.15, "Paid", null, null) }),
              // Set back to Not Invoiced: a leftover invoice date doesn't count.
              ms("Reversed", { status: "COMPLETED", actualDate: d("2026-12-02"), payment: pay(0.05, "Not Invoiced", "2026-12-04") }),
              // 0% tranches add nothing.
              ms("Free", { status: "COMPLETED", actualDate: d("2026-12-02"), payment: pay(0, "Paid", "2026-12-02", "2026-12-02") }),
            ],
          }),
          project("z", { active: false, contractValue: 5_000, milestones: [ms("Archived", { status: "COMPLETED", actualDate: d("2026-11-01"), payment: pay(1, "Paid", "2026-11-01", "2026-11-20") })] }),
        ],
      })
    );
    expect(r.money.invoiced).toEqual({ now: 2_000, before: 1_000 + 5_000 });
    expect(r.money.collected).toEqual({ now: 1_000, before: 5_000 });
    expect(r.money.undated).toEqual({ invoiced: 1, paid: 1 });

    const money = summarySections(r).find((s) => s.id === "money")!.figures;
    expect(money.find((f) => f.label === "Invoiced")).toMatchObject({ now: 2_000, before: 6_000, hint: "By invoice date; leaves out 1 tranche with no invoice date" });
    expect(money.find((f) => f.label === "Collected")?.hint).toBe("By the date it was paid; leaves out 1 tranche with no paid date");
  });
});

describe("buildSummaryReport: presales", () => {
  it("is left out when the viewer can't see presales", () => expect(buildSummaryReport(input()).presales).toBeNull());

  it("counts new leads, wins and losses closed in the period, the win rate and the top lost reason", () => {
    const deal = (createdAt: string, outcome: "OPEN" | "WON" | "LOST", closedAt: string | null, valueUsd: number, lostReasonCategory: "PRICE" | "TIMELINE" | null = null) => ({ createdAt: d(createdAt), outcome, closedAt: closedAt ? d(closedAt) : null, valueUsd, lostReasonCategory });
    const r = buildSummaryReport(
      input({
        presales: {
          deals: [
            deal("2026-12-01", "OPEN", null, 100),
            deal("2026-12-05", "WON", "2026-12-15", 5_000),
            deal("2026-10-01", "LOST", "2026-12-02", 2_000, "PRICE"),
            deal("2026-10-01", "LOST", "2026-12-03", 1_000, "PRICE"),
            deal("2026-10-01", "LOST", "2026-12-04", 500, "TIMELINE"),
            deal("2026-11-02", "WON", "2026-11-20", 3_000),
          ],
          openCount: 1,
          openValueUsd: 100,
          weightedValueUsd: 10,
          expectedWins: { count: 1, weightedUsd: 10 },
          stuck: 0,
        },
      })
    );
    expect(r.presales).toMatchObject({
      newLeads: { now: 2, before: 1 },
      won: { now: 1, before: 1 },
      wonValue: { now: 5_000, before: 3_000 },
      lost: { now: 3, before: 0 },
      lostValue: 3_500,
      winRate: { now: 0.25, before: 1 },
      topLostReason: { label: expect.any(String), count: 2 },
      openCount: 1,
    });
  });

  it("has no win rate until a deal closes", () => {
    const r = buildSummaryReport(input({ presales: { deals: [], openCount: 0, openValueUsd: 0, weightedValueUsd: 0, expectedWins: { count: 0, weightedUsd: 0 }, stuck: 0 } }));
    expect(r.presales).toMatchObject({ winRate: { now: null, before: null }, topLostReason: null });
  });
});

describe("buildSummaryReport: risk & quality", () => {
  it("counts new high risks, escalations, overdue actions and code reviews by their newest result", () => {
    const risk = (o: Partial<SummaryInput["risks"][number]>) => ({ projectId: "a", type: "Risk", status: "Open", probability: "High", impact: "High", dateRaised: null, escalatedAt: null, ...o });
    const r = buildSummaryReport(
      input({
        projects: [project("a"), project("z", { active: false })],
        risks: [
          risk({ dateRaised: d("2026-12-03") }),
          risk({ dateRaised: d("2026-12-04"), status: "Closed" }), // raised high in the period, closed since: still counted
          risk({ dateRaised: d("2026-12-05"), probability: "Low" }),
          risk({ dateRaised: d("2026-12-06"), type: "Opportunity" }),
          risk({ dateRaised: d("2026-11-06"), escalatedAt: d("2026-12-01") }),
        ],
        actions: [
          { projectId: "a", status: "Open", dueDate: d("2026-12-01"), escalatedAt: d("2026-11-30") },
          { projectId: "a", status: "Open", dueDate: d("2026-12-22"), escalatedAt: null }, // due today: not overdue
          { projectId: "a", status: "Done", dueDate: d("2026-12-01"), escalatedAt: null },
          { projectId: "z", status: "Open", dueDate: d("2026-12-01"), escalatedAt: null }, // archived project
        ],
        reviews: [
          { projectId: "a", prKey: "#1", createdAt: d("2026-12-02"), failedRequired: 2 },
          { projectId: "a", prKey: "#1", createdAt: d("2026-12-09"), failedRequired: 0 },
          { projectId: "a", prKey: "#2", createdAt: d("2026-12-10"), failedRequired: 1 },
          { projectId: "a", prKey: "#3", createdAt: d("2026-11-10"), failedRequired: 1 },
        ],
      })
    );
    expect(r.risk).toMatchObject({
      newHighRisks: { now: 2, before: 1 },
      escalations: { now: 1, before: 1 },
      overdueActions: 1,
      reviewedPrs: { now: 2, before: 1 },
      failedReviews: { now: 1, before: 1 },
    });
  });
});

describe("summarySections and summarySheets", () => {
  const report = buildSummaryReport(input({ projects: [project("a", { rag: "AMBER" })] }));

  it("labels every figure once, presales only when the report has it", () => {
    const sections = summarySections(report);
    expect(sections.map((s) => s.id)).toEqual(["headline", "delivery", "money", "risk"]);
    const labels = sections.flatMap((s) => s.figures.map((f) => f.label));
    expect(new Set(labels).size).toBe(labels.length);
    expect(sections[0].figures.find((f) => f.label === "Health: At Risk")).toMatchObject({ now: 1, before: null });
    expect(sections[0].figures.find((f) => f.label === "Active projects")?.before).toBeUndefined(); // not compared
  });

  it("downloads the figures with the periods as columns, plus coming up and got worse", () => {
    const period = summaryPeriod({}, TODAY);
    const sheets = summarySheets(period, report);
    expect(sheets.map((s) => s.name)).toEqual(["Summary", "Coming up", "Got worse"]);
    expect(Object.keys(sheets[0].rows[0])).toEqual(["Section", "Figure", "December 2026", "November 2026", "Note"]);
    expect(sheets[0].rows.find((x) => x.Figure === "Average governance (%)")).toMatchObject({ "December 2026": 50, "November 2026": "" });
    expect(sheets[0].rows.find((x) => x.Figure === "Tranches due (USD)")).toMatchObject({ "December 2026": 0, "November 2026": 0 });
    expect(sheets[1].rows).toEqual([{ Due: "", Project: "No milestones due in the next 30 days", Milestone: "" }]);
    expect(sheets[2].rows).toEqual([{ Project: "No project got worse", Was: "", Now: "", Reasons: "" }]);
  });

  it("leaves money out without Sees money, and deal values without presales money", () => {
    const withPresales = buildSummaryReport(
      input({ presales: { deals: [], openCount: 2, openValueUsd: 100, weightedValueUsd: 10, expectedWins: { count: 0, weightedUsd: 0 }, stuck: 0 } })
    );
    const noMoney = summarySections(withPresales, { money: false, dealValues: false });
    expect(noMoney.map((s) => s.id)).toEqual(["headline", "delivery", "presales", "risk"]);
    expect(noMoney.flatMap((s) => s.figures).filter((f) => f.format === "money")).toEqual([]);
    expect(noMoney.find((s) => s.id === "presales")?.figures.map((f) => f.label)).toContain("Open deals");
    // Someone who works deals but doesn't see project money keeps deal values.
    const dealsOnly = summarySections(withPresales, { money: false, dealValues: true });
    expect(dealsOnly.find((s) => s.id === "presales")?.figures.map((f) => f.label)).toContain("Open value");
    const sheet = summarySheets(summaryPeriod({}, TODAY), withPresales, { money: false, dealValues: false })[0].rows;
    expect(sheet.some((x) => String(x.Figure).endsWith("(USD)"))).toBe(false);
  });
});
