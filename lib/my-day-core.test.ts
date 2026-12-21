import { describe, expect, it } from "vitest";
import type { ReminderItem } from "@/lib/notifications";
import { buildDayItems, groupByWho, isForToday, myReminders, splitDay, whenText, type DayItem, type DayProject, type StepData, type Viewer } from "./my-day-core";

const today = new Date(2026, 11, 21, 15);
const day = (n: number) => new Date(2026, 11, 21 + n);
const pm: Viewer = { personId: "me", name: "Rafi", oversees: false };
const admin: Viewer = { personId: "boss", name: "Nadia", oversees: true };
const mine = new Map<string, DayProject>([["p1", { id: "p1", name: "Atlas", client: "Atlas Museum", pmName: "Rafi", mine: true }]]);
const theirs = new Map<string, DayProject>([["p1", { ...mine.get("p1")!, mine: false }]]);

const reminder = (p: Partial<ReminderItem> = {}): ReminderItem => ({
  href: "/x", contextLabel: "Atlas", groupId: "p1", projectId: "p1", source: "ACTION_ITEM", entityId: "a1", context: "", itemText: "Call them", plannedDate: day(0), band: "DUE_SOON", priority: "Medium",
  owner: { personId: "me", name: "Rafi" }, ...p,
});
const deal = (p: Partial<ReminderItem> = {}) => reminder({ projectId: undefined, groupId: "d1", source: "PRESALES_OPPORTUNITY", entityId: "d1", ...p });
const none: StepData = { changeRequests: [], milestones: [], releases: [], escalations: [], dependencies: [] };
const cr = (p = {}) => ({ id: "c1", projectId: "p1", crCode: "CR-01", title: "Add a map", status: "Proposed", clientSignoff: "Pending", wbsUpdated: "No", dateRaised: day(-4), ...p });
const release = (p = {}) => ({ id: "r1", projectId: "p1", version: "1.0", name: "Beta", type: "UAT", releaseDate: day(-3), deploymentStatus: "Deployed", approvalStatus: "Approved", uatSignoffStatus: "Pending", uatCases: 0, ...p });
const escalation = (p = {}) => ({ kind: "risk" as const, id: "k1", projectId: "p1", description: "No devices", status: "Open", escalatedAt: day(-2), escalatedBy: "Nadia" as string | null, note: null, ...p });
const build = (r: ReminderItem[], d: Partial<StepData> = {}, me = pm, projects = mine) => buildDayItems(r, { ...none, ...d }, me, projects, today);
const brief = (items: DayItem[]) => items.map((i) => [i.source, i.who]);

describe("whose it is", () => {
  it("is the PM's when they own it, or when nobody does on their project", () => {
    expect(brief(build([reminder(), reminder({ entityId: "a2", owner: { personId: null, name: null } })]))).toEqual([["ACTION_ITEM", null], ["ACTION_ITEM", null]]);
  });
  it("waits for the owner otherwise, and for the project's PM when an Admin looks", () => {
    expect(brief(build([reminder({ owner: { personId: "sara", name: "Sara" } })]))).toEqual([["ACTION_ITEM", "Sara"]]);
    expect(brief(build([reminder({ owner: { personId: null, name: null } })], {}, admin, theirs))).toEqual([["ACTION_ITEM", "Rafi"]]);
  });
  it("matches by name only when one side has no People record", () => {
    expect(build([reminder({ owner: { personId: null, name: " rafi " } })])[0].who).toBeNull();
    expect(build([reminder({ owner: { personId: "other-rafi", name: "Rafi" } })])[0].who).toBe("Rafi");
    expect(build([reminder()], {}, { ...pm, personId: null })[0].who).toBeNull();
  });
  it("leaves other people's deals out for a PM, but not for an Admin", () => {
    const sara = { owner: { personId: "sara", name: "Sara" }, dealOwnerId: "sara" };
    expect(build([deal(sara)])).toEqual([]);
    expect(build([deal({ owner: { personId: null, name: null } })])).toEqual([]);
    expect(brief(build([deal(sara), deal({ entityId: "d2", owner: { personId: null, name: null } })], {}, admin))).toEqual([["PRESALES_OPPORTUNITY", "Sara"], ["PRESALES_OPPORTUNITY", "No owner yet"]]);
    expect(build([deal({ dealOwnerId: "me" })])[0].who).toBeNull();
    // Someone else's action on the PM's own deal is one to chase.
    expect(build([deal({ source: "PRESALES_ACTION_ITEM", owner: { personId: "sara", name: "Sara" }, dealOwnerId: "me" })])[0].who).toBe("Sara");
  });
});

describe("steps", () => {
  const texts = (d: Partial<StepData>, me = pm, projects = mine) => build([], d, me, projects).map((i) => `${i.source} ${i.who ?? "me"}`);
  it("follows a change request from sign-off to approval to the WBS", () => {
    expect(texts({ changeRequests: [cr()] })).toEqual(["CR_SIGNOFF Atlas Museum"]);
    expect(texts({ changeRequests: [cr({ clientSignoff: "Signed" })] })).toEqual(["CR_DECISION me"]);
    expect(texts({ changeRequests: [cr({ clientSignoff: "Signed", status: "Approved" })] })).toEqual(["CR_WBS me"]);
    expect(texts({ changeRequests: [cr({ status: "In Progress" })] })).toEqual(["CR_SIGNOFF Atlas Museum", "CR_WBS me"]);
    expect(texts({ changeRequests: [cr({ clientSignoff: "Signed", status: "Completed", wbsUpdated: "Yes" }), cr({ status: "Rejected" })] })).toEqual([]);
    expect(texts({ changeRequests: [cr({ clientSignoff: "Signed" })] }, admin, theirs)).toEqual(["CR_DECISION Rafi"]);
  });
  it("waits for the client on a completed milestone, unless it has no payment record", () => {
    const m = { id: "m1", projectId: "p1", name: "Beta", status: "COMPLETED", actualDate: day(-9), clientSignoff: "Pending" as string | null };
    expect(texts({ milestones: [m] })).toEqual(["MILESTONE_SIGNOFF Atlas Museum"]);
    expect(texts({ milestones: [{ ...m, clientSignoff: null }, { ...m, clientSignoff: "Signed" }, { ...m, status: "IN_PROGRESS" }] })).toEqual([]);
    expect(texts({ milestones: [m] }, pm, new Map([["p1", { ...mine.get("p1")!, client: null }]]))).toEqual(["MILESTONE_SIGNOFF The client"]);
  });
  it("asks for a release's approval a week ahead", () => {
    const planned = { deploymentStatus: "Planned", approvalStatus: "Pending", type: "PRODUCTION" };
    expect(texts({ releases: [release({ ...planned, releaseDate: day(7) })] })).toEqual(["RELEASE_APPROVAL me"]);
    expect(texts({ releases: [release({ ...planned, releaseDate: day(8) }), release({ ...planned, releaseDate: null }), release({ ...planned, approvalStatus: "Approved" })] })).toEqual([]);
  });
  it("judges UAT by the newest build the client has", () => {
    expect(texts({ releases: [release()] })).toEqual(["UAT_SIGNOFF Atlas Museum"]);
    expect(texts({ releases: [release(), release({ id: "r2", releaseDate: day(-1), uatSignoffStatus: "Signed" })] })).toEqual([]);
    expect(texts({ releases: [release({ uatSignoffStatus: "Rejected" })] })).toEqual(["UAT_REJECTED me"]);
    expect(texts({ releases: [release({ type: "INTERNAL" })] })).toEqual([]);
    expect(texts({ releases: [release({ type: "STAGING", uatCases: 3 })] })).toEqual(["UAT_SIGNOFF Atlas Museum"]);
  });
  it("points an escalation at the PM, or upwards when the PM raised it", () => {
    expect(texts({ escalations: [escalation()] })).toEqual(["ESCALATION me"]);
    expect(texts({ escalations: [escalation()] }, admin, theirs)).toEqual(["ESCALATION Rafi"]);
    expect(texts({ escalations: [escalation({ escalatedBy: "Rafi" })] })).toEqual(["ESCALATION Super Admin or Admin"]);
    expect(texts({ escalations: [escalation({ escalatedBy: "Rafi" })] }, admin, theirs)).toEqual(["ESCALATION me"]);
    expect(texts({ escalations: [escalation({ status: "Closed" }), escalation({ kind: "action", status: "Done" })] })).toEqual([]);
  });
  it("shows an escalated action item once", () => {
    const escalated = [escalation({ kind: "action", id: "a1", escalatedBy: "Rafi" })];
    // Mine and due: stays under Today, with its buttons.
    const [i, ...rest] = build([reminder({ escalatedBy: "Rafi" })], { escalations: escalated });
    expect([i.source, i.who, i.detail, rest.length]).toEqual(["ACTION_ITEM", null, "Escalated by Rafi", 0]);
    // The Admin sees it as waiting for them, not as Rafi's reminder.
    expect(brief(build([reminder({ escalatedBy: "Rafi" })], { escalations: escalated }, admin, theirs))).toEqual([["ESCALATION", null]]);
  });
  it("adds less urgent dependencies due this week, without repeating a reminder", () => {
    const d = (id: string, expectedDate: Date) => ({ id, projectId: "p1", description: "Logo files", responsible: "Atlas Museum", expectedDate });
    const items = build([reminder({ source: "DEPENDENCY", entityId: "x", owner: { personId: null, name: "Atlas Museum" } })], { dependencies: [d("x", day(-1)), d("y", day(7)), d("z", day(8))] });
    expect(items.map((i) => [i.entityId, i.who])).toEqual([["x", "Atlas Museum"], ["y", "Atlas Museum"]]);
  });
});

describe("the page", () => {
  const items = build([reminder({ entityId: "late", plannedDate: day(-2) }), reminder({ entityId: "now" }), reminder({ entityId: "soon", plannedDate: day(1) }), reminder({ entityId: "sara", plannedDate: day(-1), owner: { personId: "sara", name: "Sara" } })], { changeRequests: [cr(), cr({ id: "c2", clientSignoff: "Signed" })] });
  it("splits into today, this week and who's waiting, each thing once", () => {
    const d = splitDay(items, today);
    const ids = (l: DayItem[]) => l.map((i) => i.entityId);
    expect([ids(d.today), ids(d.week), ids(d.onMe), ids(d.onOthers)]).toEqual([["late", "now"], ["soon"], ["c2"], ["c1", "sara"]]);
  });
  it("counts the badge as the Today list", () => {
    const list = myReminders([reminder({ entityId: "late", plannedDate: day(-2) }), reminder({ entityId: "soon", plannedDate: day(1) }), reminder({ entityId: "sara", owner: { personId: "sara", name: "Sara" } })], pm, mine);
    expect(list.filter((i) => isForToday(i, today)).map((i) => i.entityId)).toEqual(["late"]);
  });
  it("groups who to chase, the latest first", () => {
    expect(groupByWho(splitDay(items, today).onOthers, today).map((g) => [g.who, g.late, g.items.length])).toEqual([["Sara", 1, 1], ["Atlas Museum", 0, 1]]);
  });
  it("says when in words", () => {
    const at = (n: number, dateKind: "DUE" | "SINCE" = "DUE") => whenText({ date: day(n), dateKind }, today);
    expect([at(-1), at(0), at(1), at(3), at(-12, "SINCE"), at(0, "SINCE"), whenText({ date: null, dateKind: "SINCE" }, today)]).toEqual(["1 day overdue", "Due today", "Due tomorrow", "Due in 3 days", "Waiting 12 days", "New today", ""]);
  });
});
