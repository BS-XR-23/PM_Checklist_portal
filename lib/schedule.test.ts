import { describe, it, expect } from "vitest";
import {
  addDays,
  computePlannedDate,
  daysBetween,
  defaultNotApplicableFor,
  defaultRuleFor,
  fillSchedule,
  guessProjectType,
  keyPeopleFrom,
  rolesByPerson,
  isProfileNaNote,
  offsetScale,
  profileChanges,
  profileNaNote,
  reassignChanges,
  rescheduleChanges,
  type ScheduleItem,
} from "./schedule";

const d = (s: string) => new Date(`${s}T00:00:00`);
const ymd = (x: Date | null | undefined) =>
  x ? `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}` : null;

const item = (over: Partial<ScheduleItem> = {}): ScheduleItem => ({
  id: "i1",
  status: "NOT_STARTED",
  isRecurring: false,
  plannedDate: null,
  ownerPersonId: null,
  owner: null,
  dueAnchor: "START",
  dueOffsetDays: 7,
  ownerRole: "PM",
  ...over,
});

describe("date helpers", () => {
  it("adds calendar days across month ends", () => {
    expect(ymd(addDays(d("2026-01-30"), 3))).toBe("2026-02-02");
    expect(ymd(addDays(d("2026-03-01"), -1))).toBe("2026-02-28");
  });
  it("counts whole days between dates", () => {
    expect(daysBetween(d("2026-01-01"), d("2026-05-01"))).toBe(120);
    expect(daysBetween(d("2026-05-01"), d("2026-01-01"))).toBe(-120);
  });
});

describe("offsetScale", () => {
  it("is 1 for a project of the reference length or longer, or with a missing date", () => {
    expect(offsetScale(d("2026-01-01"), d("2026-05-01"))).toBe(1);
    expect(offsetScale(d("2026-01-01"), d("2027-01-01"))).toBe(1);
    expect(offsetScale(d("2026-01-01"), null)).toBe(1);
  });
  it("compresses short projects, never below a quarter", () => {
    expect(offsetScale(d("2026-01-01"), d("2026-03-02"))).toBeCloseTo(0.5);
    expect(offsetScale(d("2026-01-01"), d("2026-01-08"))).toBe(0.25);
    expect(offsetScale(d("2026-01-10"), d("2026-01-01"))).toBe(0.25);
  });
});

describe("computePlannedDate", () => {
  const start = d("2026-01-01");
  const end = d("2026-05-01");
  it("schedules from the start or the end", () => {
    expect(ymd(computePlannedDate({ dueAnchor: "START", dueOffsetDays: 21 }, start, end))).toBe("2026-01-22");
    expect(ymd(computePlannedDate({ dueAnchor: "END", dueOffsetDays: -7 }, start, end))).toBe("2026-04-24");
    expect(ymd(computePlannedDate({ dueAnchor: "END", dueOffsetDays: 14 }, start, end))).toBe("2026-05-15");
  });
  it("returns null without a rule or without the anchor date", () => {
    expect(computePlannedDate({ dueAnchor: null, dueOffsetDays: 7 }, start, end)).toBeNull();
    expect(computePlannedDate({ dueAnchor: "START", dueOffsetDays: null }, start, end)).toBeNull();
    expect(computePlannedDate({ dueAnchor: "END", dueOffsetDays: -7 }, start, null)).toBeNull();
    expect(computePlannedDate({ dueAnchor: "BOGUS", dueOffsetDays: 1 }, start, end)).toBeNull();
  });
  it("scales offsets on a short project so kickoff stays before the end", () => {
    const shortEnd = d("2026-03-02"); // 60 days -> scale 0.5
    expect(ymd(computePlannedDate({ dueAnchor: "START", dueOffsetDays: 28 }, start, shortEnd))).toBe("2026-01-15");
    expect(ymd(computePlannedDate({ dueAnchor: "END", dueOffsetDays: -14 }, start, shortEnd))).toBe("2026-02-23");
  });
});

describe("template defaults", () => {
  it("uses the stage rule and the checklist's owner role", () => {
    expect(defaultRuleFor("PM", "Planning", "Prepare the Project Management Plan", false)).toEqual({ dueAnchor: "START", dueOffsetDays: 21, ownerRole: "PM" });
    expect(defaultRuleFor("DEV", "Quality Gate", "Build generated successfully", false)).toEqual({ dueAnchor: "END", dueOffsetDays: -14, ownerRole: "TECH_LEAD" });
  });
  it("gives recurring items an owner but no date", () => {
    expect(defaultRuleFor("PM", "Development", "Hold sprint planning meeting", true)).toEqual({ dueAnchor: null, dueOffsetDays: null, ownerRole: "PM" });
  });
  it("overrides the stage rule for specific items", () => {
    expect(defaultRuleFor("DEVOPS", "CI/CD", "Schedule and execute production deployment; run smoke test", false).dueAnchor).toBe("END");
  });
  it("has no rule for an unknown stage", () => {
    expect(defaultRuleFor("PM", "Presales", "x", false).dueAnchor).toBeNull();
  });
  it("excludes web-only items from store certification", () => {
    expect(defaultNotApplicableFor("PM", "Submit and obtain platform/app-store certification (Meta Quest Store)")).toEqual(["WEBXR"]);
    expect(defaultNotApplicableFor("PM", "Hold a lessons-learned session")).toEqual([]);
  });
});

describe("profileChanges", () => {
  const base = { id: "a", status: "NOT_STARTED", notes: null, notApplicableFor: ["WEBXR"] };
  it("marks untouched excluded items N/A with a reason", () => {
    expect(profileChanges([base], "WEBXR")).toEqual([{ id: "a", status: "NOT_APPLICABLE", notes: profileNaNote("WEBXR") }]);
    expect(isProfileNaNote(profileNaNote("WEBXR"))).toBe(true);
  });
  it("leaves touched items alone", () => {
    expect(profileChanges([{ ...base, status: "IN_PROGRESS" }], "WEBXR")).toEqual([]);
    expect(profileChanges([{ ...base, notes: "client wants it" }], "WEBXR")).toEqual([]);
    expect(profileChanges([{ ...base, status: "NOT_APPLICABLE", notes: "PM decided" }], "VR")).toEqual([]);
  });
  it("restores items an earlier profile excluded", () => {
    expect(profileChanges([{ ...base, status: "NOT_APPLICABLE", notes: profileNaNote("WEBXR") }], "VR")).toEqual([{ id: "a", status: "NOT_STARTED", notes: null }]);
    expect(profileChanges([{ ...base, status: "NOT_APPLICABLE", notes: profileNaNote("WEBXR") }], null)).toEqual([{ id: "a", status: "NOT_STARTED", notes: null }]);
  });
  it("does nothing for items the profile doesn't exclude", () => {
    expect(profileChanges([base], "VR")).toEqual([]);
  });
});

describe("fillSchedule", () => {
  const start = d("2026-01-01");
  const end = d("2026-05-01");
  it("fills an empty date and owner", () => {
    expect(fillSchedule([item()], start, end, { PM: "p1" })).toEqual([{ id: "i1", plannedDate: d("2026-01-08"), ownerPersonId: "p1" }]);
  });
  it("never overwrites what someone set", () => {
    expect(fillSchedule([item({ plannedDate: d("2026-02-01"), ownerPersonId: "p9" })], start, end, { PM: "p1" })).toEqual([]);
    expect(fillSchedule([item({ owner: "Free text name" })], start, end, { PM: "p1" })).toEqual([{ id: "i1", plannedDate: d("2026-01-08") }]);
  });
  it("skips started items, and gives recurring items an owner only", () => {
    expect(fillSchedule([item({ status: "IN_PROGRESS" })], start, end, { PM: "p1" })).toEqual([]);
    expect(fillSchedule([item({ isRecurring: true })], start, end, { PM: "p1" })).toEqual([{ id: "i1", ownerPersonId: "p1" }]);
  });
  it("skips roles with no key person", () => {
    expect(fillSchedule([item({ ownerRole: "QA_LEAD", dueAnchor: null })], start, end, { PM: "p1" })).toEqual([]);
  });
});

describe("rescheduleChanges", () => {
  const oldDates = { start: d("2026-01-01"), end: d("2026-05-01") };
  it("moves start-anchored and unanchored items with the start, end-anchored with the end", () => {
    const items = [
      item({ id: "s", plannedDate: d("2026-01-08"), dueAnchor: "START" }),
      item({ id: "e", plannedDate: d("2026-04-24"), dueAnchor: "END" }),
      item({ id: "n", plannedDate: d("2026-02-01"), dueAnchor: null }),
    ];
    const changes = rescheduleChanges(items, oldDates, { start: d("2026-01-15"), end: d("2026-05-08") });
    expect(changes.map((c) => [c.id, ymd(c.to)])).toEqual([
      ["s", "2026-01-22"],
      ["e", "2026-05-01"],
      ["n", "2026-02-15"],
    ]);
  });
  it("leaves started, undated and recurring items alone", () => {
    const items = [item({ status: "COMPLETED", plannedDate: d("2026-01-08") }), item({ plannedDate: null }), item({ isRecurring: true, plannedDate: d("2026-01-08") })];
    expect(rescheduleChanges(items, oldDates, { start: d("2026-02-01"), end: d("2026-06-01") })).toEqual([]);
  });
  it("does nothing when a date was missing before", () => {
    expect(rescheduleChanges([item({ plannedDate: d("2026-01-08") })], { start: null, end: null }, oldDates)).toEqual([]);
  });
});

describe("reassignChanges", () => {
  it("moves unassigned items and the previous key person's open items", () => {
    const items = [
      item({ id: "a" }),
      item({ id: "b", ownerPersonId: "old" }),
      item({ id: "c", ownerPersonId: "someone-else" }),
      item({ id: "d", ownerPersonId: "old", status: "COMPLETED" }),
      item({ id: "e", ownerRole: "QA_LEAD" }),
    ];
    expect(reassignChanges(items, "PM", "old", "new")).toEqual(["a", "b"]);
  });
  it("does nothing without a new person", () => {
    expect(reassignChanges([item()], "PM", "old", null)).toEqual([]);
    expect(reassignChanges([item()], "PM", "same", "same")).toEqual([]);
  });
});

describe("guessProjectType", () => {
  it("reads common words", () => {
    expect(guessProjectType("Unity, Meta Quest 3")).toBe("VR");
    expect(guessProjectType("WebXR + three.js")).toBe("WEBXR");
    expect(guessProjectType("ARKit app")).toBe("AR");
    expect(guessProjectType("React web portal")).toBeNull();
    expect(guessProjectType(null, undefined)).toBeNull();
  });
});


describe("key people", () => {
  it("reads roles off engagements and ignores unknown roles", () => {
    expect(keyPeopleFrom([{ personId: "a", keyRoles: ["PM", "QA_LEAD"] }, { personId: "b", keyRoles: ["TECH_LEAD", "BOGUS"] }])).toEqual({ PM: "a", QA_LEAD: "a", TECH_LEAD: "b" });
  });
  it("groups a person's roles into one engagement", () => {
    expect(Array.from(rolesByPerson({ PM: "a", QA_LEAD: "a", TECH_LEAD: "b" }).entries())).toEqual([
      ["a", ["PM", "QA_LEAD"]],
      ["b", ["TECH_LEAD"]],
    ]);
  });
});
