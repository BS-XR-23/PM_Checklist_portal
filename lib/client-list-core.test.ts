import { describe, expect, it } from "vitest";
import {
  agoLabel,
  clientKind,
  clientListQuery,
  clientTotals,
  filterClients,
  moneyColumns,
  parseClientFilter,
  parseClientSort,
  sortClients,
  type ClientListRow,
} from "./client-list-core";
import { NO_INVOICES } from "./client-dashboard-core";

const money = (contractValue = 0, collected = 0, awaiting = 0) => ({ contractValue, collected, awaiting, scheduled: 0, unallocated: contractValue - collected - awaiting, notInvoiced: contractValue - collected - awaiting });
const row = (name: string, o: Partial<ClientListRow> = {}): ClientListRow => ({
  id: name.toLowerCase(),
  name,
  industry: null,
  projects: 0,
  active: 0,
  money: money(),
  invoices: { ...NO_INVOICES },
  collectedByMonth: [],
  paidUndated: 0,
  openDeals: 0,
  openValue: 0,
  lastUpdated: null,
  ...o,
});

const ROWS = [
  row("Northwind", { industry: "Retail", projects: 2, active: 1, money: money(100_000, 40_000, 10_000), invoices: { ...NO_INVOICES, overdue: 10_000, overdueCount: 1, oldestOverdueDays: 5 }, lastUpdated: "2026-12-20T10:00:00.000Z" }),
  row("acme", { industry: "Manufacturing", projects: 1, active: 0, money: money(50_000, 50_000), openDeals: 1, openValue: 5_000, lastUpdated: "2026-06-01T00:00:00.000Z" }),
  row("Globex", { openDeals: 2, openValue: 30_000, lastUpdated: "2026-12-01T00:00:00.000Z" }),
  row("Initech", { industry: "Software" }),
];

describe("clientKind", () => {
  it("is an active client with a live project, a past client with only archived ones, a prospect with deals only", () => {
    expect(clientKind({ projects: 2, active: 1, deals: 0 })).toBe("active");
    expect(clientKind({ projects: 1, active: 0, deals: 3 })).toBe("past");
    expect(clientKind({ projects: 0, active: 0, deals: 1 })).toBe("prospect");
    expect(clientKind({ projects: 0, active: 0, deals: 0 })).toBe("none");
  });
});

describe("filterClients", () => {
  it("searches name and industry, ignoring case and extra spaces", () => {
    expect(filterClients(ROWS, "  RETAIL ", "all").rows.map((r) => r.name)).toEqual(["Northwind"]);
    expect(filterClients(ROWS, "glo", "all").rows.map((r) => r.name)).toEqual(["Globex"]);
    expect(filterClients(ROWS, "", "all").rows).toHaveLength(4);
  });

  it("filters to active clients, prospects and money outstanding, counting each for the search", () => {
    const { counts } = filterClients(ROWS, "", "all");
    expect(counts).toEqual({ all: 4, active: 1, prospects: 1, outstanding: 1, overdue: 1 });
    expect(filterClients(ROWS, "", "prospects").rows.map((r) => r.name)).toEqual(["Globex"]); // acme has a deal but also a project
    expect(filterClients(ROWS, "", "outstanding").rows.map((r) => r.name)).toEqual(["Northwind"]);
    expect(filterClients(ROWS, "soft", "active").counts).toEqual({ all: 1, active: 0, prospects: 0, outstanding: 0, overdue: 0 });
    expect(filterClients(ROWS, "", "overdue").rows.map((r) => r.name)).toEqual(["Northwind"]);
  });

  it("reads a filter from the address, or shows all", () => {
    expect(parseClientFilter("prospects")).toBe("prospects");
    expect(parseClientFilter("everything")).toBe("all");
    expect(parseClientFilter(undefined)).toBe("all");
  });
});

describe("sortClients", () => {
  const names = (key: Parameters<typeof sortClients>[1], dir: Parameters<typeof sortClients>[2]) => sortClients(ROWS, key, dir).map((r) => r.name);

  it("sorts names A to Z ignoring case, and figures largest first, ties by name", () => {
    expect(names("name", "asc")).toEqual(["acme", "Globex", "Initech", "Northwind"]);
    expect(names("name", "desc")).toEqual(["Northwind", "Initech", "Globex", "acme"]);
    expect(names("contract", "desc")).toEqual(["Northwind", "acme", "Globex", "Initech"]);
    expect(names("outstanding", "desc")).toEqual(["Northwind", "acme", "Globex", "Initech"]);
    expect(names("pipeline", "desc")).toEqual(["Globex", "acme", "Initech", "Northwind"]);
    expect(names("projects", "asc")).toEqual(["Globex", "Initech", "acme", "Northwind"]); // 1 archived project < 2 with 1 active
  });

  it("puts clients that never changed last when newest first", () => {
    expect(names("updated", "desc")).toEqual(["Northwind", "Globex", "acme", "Initech"]);
  });

  it("doesn't change the list it was given", () => {
    const copy = [...ROWS];
    sortClients(ROWS, "contract", "desc");
    expect(ROWS).toEqual(copy);
  });

  it("reads a sort from the address, with each column's usual direction", () => {
    expect(parseClientSort("outstanding-asc")).toEqual({ key: "outstanding", dir: "asc" });
    expect(parseClientSort("contract")).toEqual({ key: "contract", dir: "desc" });
    expect(parseClientSort("name")).toEqual({ key: "name", dir: "asc" });
    expect(parseClientSort("height-desc")).toEqual({ key: "name", dir: "desc" });
    expect(parseClientSort(undefined)).toEqual({ key: "name", dir: "asc" });
  });
});

describe("clientTotals and clientListQuery", () => {
  it("adds up the clients shown", () => {
    expect(clientTotals(ROWS)).toEqual({ clients: 4, contract: 150_000, collected: 90_000, outstanding: 10_000, openDeals: 3, openValue: 35_000 });
    expect(clientTotals([])).toEqual({ clients: 0, contract: 0, collected: 0, outstanding: 0, openDeals: 0, openValue: 0 });
  });

  it("leaves the defaults out of the address", () => {
    expect(clientListQuery("", "all", { key: "name", dir: "asc" })).toBe("");
    expect(clientListQuery(" acme ltd ", "prospects", { key: "pipeline", dir: "desc" })).toBe("?q=acme+ltd&show=prospects&sort=pipeline-desc");
    expect(clientListQuery("", "all", { key: "name", dir: "desc" })).toBe("?sort=name-desc");
  });
});

describe("agoLabel", () => {
  const now = new Date("2026-12-22T15:00:00Z");
  it("says how long ago, in days, months or years", () => {
    expect(agoLabel(null, now)).toBeNull();
    expect(agoLabel("2026-12-22T01:00:00.000Z", now)).toBe("today");
    expect(agoLabel("2026-12-21T23:00:00.000Z", now)).toBe("yesterday");
    expect(agoLabel("2026-12-10T00:00:00.000Z", now)).toBe("12 days ago");
    expect(agoLabel("2026-11-10T00:00:00.000Z", now)).toBe("a month ago");
    expect(agoLabel("2026-06-01T00:00:00.000Z", now)).toBe("6 months ago");
    expect(agoLabel("2025-10-01T00:00:00.000Z", now)).toBe("a year ago");
    expect(agoLabel("2023-01-01T00:00:00.000Z", now)).toBe("3 years ago");
  });
});

describe("moneyColumns", () => {
  it("leaves out a money column that is zero on every project", () => {
    expect(moneyColumns([{ money: money(10, 0, 0) }, { money: money(5, 5, 0) }])).toEqual({ collected: true, outstanding: false, notInvoiced: true });
    expect(moneyColumns([{ money: money(0) }])).toEqual({ collected: false, outstanding: false, notInvoiced: false });
  });
});
