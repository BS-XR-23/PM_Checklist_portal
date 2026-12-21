import { describe, expect, it } from "vitest";
import { STAGE_ORDER } from "./presales-stage";
import { ALL, DEAL_STAGES, NONE, STANDARD_VIEWS, isForOneProject, isSavedViewList, openingView, readViewState, sameViewName, sameViewState, viewName, type SavedViewItem, type SavedViewList } from "./saved-views-core";

const lists = Object.keys(STANDARD_VIEWS) as SavedViewList[];

describe("readViewState", () => {
  it.each(lists)("gives the standard %s view for anything unusable", (list) => {
    for (const x of [null, undefined, "x", 3, [], {}, { search: 5, sort: "x", pageSize: 11, owner: "a b", type: "constructor", level: {}, showClosed: "yes" }]) {
      expect(readViewState(list, x)).toEqual(STANDARD_VIEWS[list]);
    }
  });
  it("keeps every valid part, and nothing else", () => {
    const tasks = { search: "login", sprint: NONE, assignee: "ckx1_abc-2", sort: { key: "done", dir: "desc" }, pageSize: 50 };
    expect(readViewState("tasks", { ...tasks, extra: 1 })).toEqual(tasks);
    const risks = { search: "vendor", type: "Issue", level: "high", owner: NONE, showClosed: true };
    expect(readViewState("risks", risks)).toEqual(risks);
    const presales = { search: "", outcome: "WON", owner: "p1", stage: "PROPOSAL", sort: "value", pageSize: 25 };
    expect(readViewState("presales", presales)).toEqual(presales);
    const people = { search: "qa", engagement: "bench", account: "unlinked", nameOrder: "desc", pageSize: 25 };
    expect(readViewState("people", people)).toEqual(people);
  });
  it("puts back only the part that's no longer valid", () => {
    expect(readViewState("presales", { stage: "OLD_STAGE", outcome: "OPEN" })).toEqual({ ...STANDARD_VIEWS.presales, outcome: "OPEN" });
  });
  it("cuts an endless search", () => expect(readViewState("people", { search: "x".repeat(5000) }).search).toHaveLength(200));
  it("knows every deal stage", () => expect(DEAL_STAGES).toEqual([ALL, ...STAGE_ORDER]));
});

describe("sameViewState", () => {
  it("ignores the order the parts were stored in (JSON columns reorder them)", () => {
    const a = { search: "x", sprint: ALL, assignee: ALL, sort: { key: "done", dir: "asc" } as const, pageSize: 10 as const };
    const b = { pageSize: 10 as const, sort: { dir: "asc", key: "done" } as const, assignee: ALL, sprint: ALL, search: "x" };
    expect(sameViewState("tasks", a, b)).toBe(true);
    expect(sameViewState("tasks", a, { ...b, sort: { key: "done", dir: "desc" } })).toBe(false);
  });
});

describe("isForOneProject", () => {
  it("is only so for a view that picks a sprint or a person of the project", () => {
    expect(isForOneProject("tasks", { ...STANDARD_VIEWS.tasks, search: "x", sprint: NONE, assignee: NONE })).toBe(false);
    expect(isForOneProject("tasks", { ...STANDARD_VIEWS.tasks, sprint: "s1" })).toBe(true);
    expect(isForOneProject("tasks", { ...STANDARD_VIEWS.tasks, assignee: "p1" })).toBe(true);
    expect(isForOneProject("risks", { ...STANDARD_VIEWS.risks, level: "high", owner: NONE })).toBe(false);
    expect(isForOneProject("risks", { ...STANDARD_VIEWS.risks, owner: "p1" })).toBe(true);
    expect(isForOneProject("presales", { ...STANDARD_VIEWS.presales, owner: "p1" })).toBe(false);
  });
});

describe("openingView", () => {
  const v = (id: string, isDefault: boolean, projectId: string | null = null): SavedViewItem<"risks"> => ({ id, name: id, isDefault, projectId, state: STANDARD_VIEWS.risks });
  it("prefers this project's own over the one for everywhere", () => {
    expect(openingView([v("a", true), v("b", true, "p")])?.id).toBe("b");
    expect(openingView([v("a", true), v("b", false, "p")])?.id).toBe("a");
    expect(openingView([v("a", false)])).toBeNull();
  });
});

describe("names and lists", () => {
  it("tidies names and refuses unusable ones", () => {
    expect(viewName("  My \n  view ")).toBe("My view");
    expect(() => viewName("   ")).toThrow("Give the view a name.");
    expect(() => viewName(undefined)).toThrow();
    expect(() => viewName("x".repeat(61))).toThrow("60");
    expect(sameViewName("High risks", "high RISKS")).toBe(true);
  });
  it("only accepts its own lists", () => {
    expect(lists.every(isSavedViewList)).toBe(true);
    expect(["toString", "projects", "", null].some(isSavedViewList)).toBe(false);
  });
});
