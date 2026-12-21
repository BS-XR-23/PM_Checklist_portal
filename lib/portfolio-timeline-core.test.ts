import { describe, expect, it } from "vitest";
import { barIn, dateProblem, groupMarks, monthsIn, nextMark, position, showsIn, sortProjects, toTimelineProject, windowFor, type Mark, type TimelineInput } from "./portfolio-timeline-core";

const today = new Date(2026, 11, 21, 15);
const d = (m: number, day: number, y = 2026) => new Date(y, m - 1, day);
const milestone = (p = {}) => ({ id: "m1", name: "Beta", status: "NOT_STARTED", plannedDate: null as Date | null, forecastDate: null as Date | null, actualDate: null as Date | null, payment: null, ...p });
const release = (p = {}) => ({ id: "r1", version: "1.0", name: "Beta", releaseDate: d(12, 30) as Date | null, deploymentStatus: "Planned", ...p });
const project = (p: Partial<TimelineInput> = {}) => toTimelineProject({ id: "p", name: "Atlas", client: null, pmName: null, rag: "GREEN", healthReasons: [], startDate: d(10, 1), endDate: d(12, 31), sprints: [], milestones: [], releases: [], ...p }, today);

describe("a project's bar", () => {
  it("runs over Setup's dates", () => {
    expect(project()).toMatchObject({ start: d(10, 1), end: d(12, 31), startWorkedOut: false, runsTo: null });
    expect(dateProblem(project(), today)).toBeNull();
  });
  it("runs on to a last milestone after the end date", () => {
    const p = project({ milestones: [milestone({ plannedDate: d(12, 20), forecastDate: d(1, 15, 2027) })] });
    expect(p.runsTo).toEqual(d(1, 15, 2027));
    expect(dateProblem(p, today)).toBe("Runs 15 days past its end date");
  });
  it("says when an active project has passed its end", () => {
    expect(dateProblem(project({ endDate: d(12, 20) }), today)).toBe("Still active 1 day after its end date");
    expect(dateProblem(project({ endDate: d(12, 21) }), today)).toBeNull();
  });
  it("works dates out from sprints and milestones when Setup has none", () => {
    const p = project({ startDate: null, endDate: null, sprints: [{ startDate: d(9, 6) }], milestones: [milestone({ plannedDate: d(11, 1) }), milestone({ id: "na", status: "NOT_APPLICABLE", plannedDate: d(1, 1) })] });
    expect(p).toMatchObject({ start: d(9, 6), end: d(11, 1), startWorkedOut: true, runsTo: null });
  });
  it("draws none without both ends, or with them the wrong way round", () => {
    expect(project({ startDate: null, endDate: null })).toMatchObject({ start: null, end: null });
    expect(project({ endDate: null })).toMatchObject({ start: null, end: null });
    expect(project({ endDate: d(9, 1) })).toMatchObject({ start: null, end: null, startWorkedOut: false });
  });
  it("needs more than one milestone when Setup has no start", () => {
    const one = { milestones: [milestone({ plannedDate: d(12, 31) })] };
    expect(project({ startDate: null, endDate: null, ...one })).toMatchObject({ start: null, end: null });
    expect(project({ startDate: null, ...one })).toMatchObject({ start: null, end: null });
    expect(project({ startDate: null, ...one }).marks).toHaveLength(1);
    expect(project({ startDate: d(12, 31) }).start).toEqual(d(12, 31)); // a one-day project
  });
});

describe("marks", () => {
  it("dates a milestone by its actual, forecast, then planned date", () => {
    const m = project({
      milestones: [
        milestone({ id: "done", status: "COMPLETED", plannedDate: d(11, 1), forecastDate: d(11, 3), actualDate: d(11, 8) }),
        milestone({ id: "late", plannedDate: d(12, 20) }),
        milestone({ id: "today", plannedDate: d(12, 21) }),
        milestone({ id: "moved", plannedDate: d(12, 22), forecastDate: d(12, 23) }),
        milestone({ id: "undated" }),
        milestone({ id: "na", status: "NOT_APPLICABLE", plannedDate: d(12, 1) }),
      ],
    }).marks;
    expect(m.map((x) => [x.id, x.state, x.note])).toEqual([["done", "done", "7 days after plan"], ["late", "late", null], ["today", "open", null], ["moved", "open", "1 day after plan"]]);
    expect(m[0].date).toEqual(d(11, 8));
  });
  it("doesn't call a failed release done", () => {
    const state = (deploymentStatus: string, releaseDate: Date | null = d(12, 30)) => project({ releases: [release({ deploymentStatus, releaseDate })] }).marks[0]?.state;
    expect([state("Planned"), state("Planned", d(12, 1)), state("Deployed", d(12, 1)), state("Rolled Back"), state("Failed"), state("Planned", null)]).toEqual(["open", "late", "done", "late", "late", undefined]);
  });
  it("finds the next one of a kind", () => {
    const p = project({ milestones: [milestone({ id: "a", status: "COMPLETED", actualDate: d(11, 1) }), milestone({ id: "b", plannedDate: d(12, 1) })], releases: [release()] });
    expect([nextMark(p, "milestone")?.id, nextMark(p, "release")?.id, nextMark(project(), "release")]).toEqual(["b", "r1", null]);
  });
});

describe("the visible dates", () => {
  const w = windowFor(6, 0, today);
  it("starts a month back, in whole months, and pages with one in common", () => {
    expect([w.from, w.to]).toEqual([d(11, 1), d(5, 1, 2027)]);
    expect(windowFor(6, 1, today).from).toEqual(d(4, 1, 2027));
    expect(windowFor(3, -1, today)).toEqual({ from: d(9, 1), to: d(12, 1) });
    expect(monthsIn(w).map((m) => m.getMonth())).toEqual([10, 11, 0, 1, 2, 3]);
  });
  it("cuts a bar at the edges and includes its last day", () => {
    expect(barIn(d(1, 1), d(12, 31, 2027), w)).toEqual({ left: 0, width: 100 });
    expect(barIn(d(10, 1), d(10, 31), w)).toBeNull();
    const one = barIn(d(11, 1), d(11, 1), w)!;
    expect([one.left, Math.round(one.width * 181) / 100]).toEqual([0, 1]);
    expect(position(d(5, 1, 2027), w)).toBe(100);
  });
  it("keeps a project that has only a mark in view", () => {
    const old = { startDate: d(1, 1), endDate: d(3, 1) };
    expect(showsIn(project(old), w)).toBe(false);
    expect(showsIn(project({ ...old, releases: [release()] }), w)).toBe(true);
    expect(showsIn(project({ startDate: null, endDate: null }), w)).toBe(false);
  });
  it("groups marks too close to tell apart, in the worst state", () => {
    const mark = (id: string, date: Date, state: Mark["state"] = "open", kind: Mark["kind"] = "milestone"): Mark => ({ id, kind, name: id, date, state, note: null });
    const g = groupMarks([mark("a", d(12, 1), "done"), mark("r", d(12, 1), "open", "release"), mark("b", d(12, 2), "late"), mark("c", d(1, 20, 2027)), mark("far", d(6, 1, 2027))], "milestone", w, 2);
    expect(g.map((x) => [x.marks.map((m) => m.id), x.state])).toEqual([[["a", "b"], "late"], [["c"], "open"]]);
  });
});

describe("sorting", () => {
  it("puts the first to end on top and undated ones last", () => {
    const list = [project({ name: "None", startDate: null, endDate: null }), project({ name: "Late", endDate: d(12, 31), milestones: [milestone({ plannedDate: d(3, 1, 2027) })] }), project({ name: "Soon", endDate: d(1, 10, 2027), rag: "RED" }), project({ name: "Also none", startDate: null, endDate: null })];
    expect(sortProjects(list, "end").map((p) => p.name)).toEqual(["Soon", "Late", "Also none", "None"]);
    expect(sortProjects(list, "health").map((p) => p.name)[0]).toBe("Soon");
    expect(sortProjects(list, "name").map((p) => p.name)).toEqual(["Also none", "Late", "None", "Soon"]);
  });
});
