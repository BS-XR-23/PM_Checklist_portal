import { describe, expect, it } from "vitest";
import { FIRST_WEEK_DAYS, firstWeek, inFirstWeek, type FirstWeekData } from "./first-week-core";
import { CHARTER_FIELDS } from "./pm-plan-rules";

const empty: FirstWeekData = {
  startDate: null,
  endDate: null,
  projectType: null,
  undatedItems: 0,
  pmFilled: false,
  hasTeam: false,
  unfilledRoles: [],
  contractValue: 0,
  milestones: [],
  allocatedPct: 0,
  rationaleFilled: false,
  charterFilled: 0,
  stakeholdersLinked: 0,
};
const full: FirstWeekData = {
  startDate: new Date(2026, 11, 1),
  endDate: new Date(2027, 2, 1),
  projectType: "VR",
  undatedItems: 0,
  pmFilled: true,
  hasTeam: true,
  unfilledRoles: [],
  contractValue: 1000,
  milestones: [
    { dated: true, owned: true },
    { dated: true, owned: true },
  ],
  allocatedPct: 1,
  rationaleFilled: true,
  charterFilled: CHARTER_FIELDS.length,
  stakeholdersLinked: 1,
};
const step = (d: Partial<FirstWeekData>, id: string) => firstWeek({ ...full, ...d }).steps.find((s) => s.id === id)!;

describe("firstWeek", () => {
  it("starts at zero: an empty project has nothing done, so nothing passes by being absent", () => {
    const w = firstWeek(empty);
    expect(w).toMatchObject({ stepsDone: 0, pct: 0, done: false });
    expect(w.next?.id).toBe("setup");
    expect(w.steps.flatMap((s) => s.parts).filter((p) => p.done)).toEqual([]);
  });

  it("is finished when every part is", () => {
    expect(firstWeek(full)).toMatchObject({ stepsDone: 4, pct: 100, done: true, next: null });
  });

  it("goes setup, team, milestones, plan and points at the first unfinished one", () => {
    expect(firstWeek(full).steps.map((s) => s.id)).toEqual(["setup", "team", "milestones", "plan"]);
    expect(firstWeek({ ...full, milestones: [], rationaleFilled: false }).next?.id).toBe("milestones");
  });

  it("never shows 100% before it's finished", () => {
    expect(firstWeek({ ...full, rationaleFilled: false }).pct).toBeLessThan(100);
  });

  it("needs both dates, and the checklist dated from them", () => {
    expect(step({ endDate: null }, "setup").left).toEqual(["Set the start and end dates", "Give the checklist items their dates"]);
    expect(step({ undatedItems: 1 }, "setup").left).toEqual(["Fill the empty dates on 1 checklist item"]);
  });

  it("names the roles nobody fills", () => {
    expect(step({ unfilledRoles: ["QA Lead", "DevOps"] }, "team").left).toEqual(["Fill or remove QA Lead, DevOps"]);
    expect(step({ hasTeam: false }, "team").left).toEqual(["Add the people who work on the project"]);
  });

  it("wants every milestone dated and owned, and the contract fully split", () => {
    expect(step({ milestones: [{ dated: false, owned: false }, { dated: true, owned: false }], allocatedPct: 0.4 }, "milestones").left).toEqual([
      "Give 1 milestone a planned date",
      "Give 2 milestones an owner",
      "Split 100% of the contract across the milestones (now 40%)",
    ]);
    expect(step({ allocatedPct: 1 / 3 + 1 / 3 + 1 / 3 }, "milestones").done).toBe(true);
    expect(step({ allocatedPct: 1.1 }, "milestones").done).toBe(false);
  });

  it("asks for no payments when there's no contract value", () => {
    const s = step({ contractValue: 0, allocatedPct: 0 }, "milestones");
    expect(s.done).toBe(true);
    expect(s.parts).toHaveLength(3);
  });

  it("counts the charter's fields", () => {
    expect(step({ charterFilled: 2 }, "plan").left).toEqual([`Fill the charter (2 of ${CHARTER_FIELDS.length} fields)`]);
  });
});

describe("inFirstWeek", () => {
  const now = new Date("2026-12-21T10:00:00Z");
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  it("covers only active projects created recently", () => {
    expect(inFirstWeek({ createdAt: ago(0), status: "ACTIVE" }, now)).toBe(true);
    expect(inFirstWeek({ createdAt: ago(FIRST_WEEK_DAYS - 1), status: "ACTIVE" }, now)).toBe(true);
    expect(inFirstWeek({ createdAt: ago(FIRST_WEEK_DAYS), status: "ACTIVE" }, now)).toBe(false);
    expect(inFirstWeek({ createdAt: ago(1), status: "ARCHIVED" }, now)).toBe(false);
  });
});
