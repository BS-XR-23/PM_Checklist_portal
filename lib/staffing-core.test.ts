import { describe, it, expect } from "vitest";
import { isRowCurrent, ownershipChanges, roleHolders, roleKeyFromName, unfilledRoles } from "./staffing-core";
import type { ScheduleItem } from "./schedule";

const d = (s: string) => new Date(`${s}T00:00:00`);
const today = d("2026-12-11");
const row = (roleKey: string | null, personId: string | null, extra: { endDate?: Date | null; createdAt?: Date } = {}) => ({
  roleKey,
  personId,
  endDate: extra.endDate ?? null,
  createdAt: extra.createdAt ?? d("2026-01-01"),
});
const item = (o: Partial<ScheduleItem> = {}): ScheduleItem => ({
  id: "i1",
  status: "NOT_STARTED",
  isRecurring: false,
  plannedDate: null,
  ownerPersonId: null,
  owner: null,
  dueAnchor: null,
  dueOffsetDays: null,
  ownerRole: "QA_LEAD",
  ...o,
});

describe("isRowCurrent", () => {
  it("counts until the end date has passed", () => {
    expect(isRowCurrent({ endDate: null }, today)).toBe(true);
    expect(isRowCurrent({ endDate: d("2026-12-11") }, today)).toBe(true);
    expect(isRowCurrent({ endDate: d("2026-12-10") }, today)).toBe(false);
  });
});

describe("roleHolders", () => {
  it("takes the earliest filled, current row per role", () => {
    const rows = [
      row("PM", "late", { createdAt: d("2026-03-01") }),
      row("PM", "early", { createdAt: d("2026-02-01") }),
      row("QA_LEAD", null),
      row("TECH_LEAD", "gone", { endDate: d("2026-11-30") }),
      row(null, "x"),
    ];
    expect(roleHolders(rows, today)).toEqual({ PM: "early" });
  });
});

describe("unfilledRoles", () => {
  it("lists each role on the plan that nobody fills now, once", () => {
    const rows = [row("PM", "p"), row("QA_LEAD", null), row("QA_LEAD", null), row("TECH_LEAD", "t", { endDate: d("2026-01-31") }), row("LEAD_WEB", null), row("LEAD_WEB", "w")];
    expect(unfilledRoles(rows, today)).toEqual(["QA_LEAD", "TECH_LEAD"]);
  });
});

describe("ownershipChanges", () => {
  it("gives a newly filled role its unassigned items and the ones that fell back to the PM", () => {
    const items = [item({ id: "a" }), item({ id: "b", ownerPersonId: "pm" }), item({ id: "c", ownerPersonId: "someone" }), item({ id: "d", status: "COMPLETED" })];
    expect(ownershipChanges(items, { PM: "pm" }, { PM: "pm", QA_LEAD: "qa" })).toEqual([{ personId: "qa", ids: ["a", "b"] }]);
  });
  it("hands an emptied role's items back to the PM", () => {
    expect(ownershipChanges([item({ ownerPersonId: "qa" })], { PM: "pm", QA_LEAD: "qa" }, { PM: "pm" })).toEqual([{ personId: "pm", ids: ["i1"] }]);
  });
  it("moves fallen-back items when the PM changes, but not other roles' holders' items", () => {
    const items = [item({ id: "a", ownerPersonId: "pm1" }), item({ id: "b", ownerRole: "TECH_LEAD", ownerPersonId: "tl" }), item({ id: "c", ownerRole: "PM", ownerPersonId: "pm1" })];
    expect(ownershipChanges(items, { PM: "pm1", TECH_LEAD: "tl" }, { PM: "pm2", TECH_LEAD: "tl" })).toEqual([{ personId: "pm2", ids: ["a", "c"] }]);
  });
  it("leaves items alone when nobody can own them, or nothing changed", () => {
    expect(ownershipChanges([item()], {}, {})).toEqual([]);
    expect(ownershipChanges([item({ ownerPersonId: "qa" })], { QA_LEAD: "qa" }, {})).toEqual([]);
    expect(ownershipChanges([item({ ownerRole: null })], {}, { PM: "pm" })).toEqual([]);
  });
});

describe("roleKeyFromName", () => {
  it("makes an upper-case key and avoids clashes", () => {
    expect(roleKeyFromName("Lead Web", [])).toBe("LEAD_WEB");
    expect(roleKeyFromName(" UI/UX designer ", [])).toBe("UI_UX_DESIGNER");
    expect(roleKeyFromName("PM", ["PM", "PM_2"])).toBe("PM_3");
    expect(roleKeyFromName("!!!", [])).toBe("ROLE");
  });
});
