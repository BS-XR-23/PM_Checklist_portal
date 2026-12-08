import { describe, it, expect } from "vitest";
import { CHECKLIST_RULE_BY_ID, isAutoSnapshot, ruleForItem, type RuleFacts } from "./checklist-rules-core";

const empty: RuleFacts = {
  pmPlan: { charterFilled: 0, charterTotal: 8, methodFilled: 0, methodTotal: 6 },
  wbs: { count: 0, estimated: 0 },
  projectEndDate: null,
  datedMilestones: 0,
  sprintsWithTasks: 0,
  prodDeploy: null,
};

const open = { type: "PM", qmsRefs: ["Q4"], status: "NOT_STARTED", isRecurring: false, autoOptOut: false };

describe("ruleForItem", () => {
  it("matches by checklist type and QMS reference", () => {
    expect(ruleForItem(open)?.id).toBe("pm-plan");
    expect(ruleForItem({ ...open, qmsRefs: ["Q9", "Q10", "Q11"] })?.id).toBe("wbs");
    expect(ruleForItem({ ...open, type: "DEVOPS", qmsRefs: ["Q39"] })?.id).toBe("prod-deploy");
    expect(ruleForItem({ ...open, type: "DEVOPS", qmsRefs: ["Q4"] })).toBeNull();
  });
  it("skips done, N/A, recurring and opted-out items", () => {
    expect(ruleForItem({ ...open, status: "COMPLETED" })).toBeNull();
    expect(ruleForItem({ ...open, status: "NOT_APPLICABLE" })).toBeNull();
    expect(ruleForItem({ ...open, isRecurring: true })).toBeNull();
    expect(ruleForItem({ ...open, autoOptOut: true })).toBeNull();
  });
  it("still applies to in-progress, at-risk and blocked items", () => {
    for (const status of ["IN_PROGRESS", "AT_RISK", "DELAYED", "BLOCKED"]) expect(ruleForItem({ ...open, status })?.id).toBe("pm-plan");
  });
});

describe("rules", () => {
  it("pm-plan needs both charter and methodology complete", () => {
    const rule = CHECKLIST_RULE_BY_ID["pm-plan"];
    expect(rule.evaluate(empty)).toBeNull();
    expect(rule.evaluate({ ...empty, pmPlan: { charterFilled: 8, charterTotal: 8, methodFilled: 5, methodTotal: 6 } })).toBeNull();
    expect(rule.evaluate({ ...empty, pmPlan: { charterFilled: 8, charterTotal: 8, methodFilled: 6, methodTotal: 6 } })?.path).toBe("pm-plan");
    expect(rule.evaluate({ ...empty, pmPlan: null })).toBeNull();
  });
  it("estimation needs every task estimated and an end date", () => {
    const rule = CHECKLIST_RULE_BY_ID.estimation;
    const end = new Date("2027-03-01");
    expect(rule.evaluate({ ...empty, wbs: { count: 4, estimated: 3 }, projectEndDate: end })).toBeNull();
    expect(rule.evaluate({ ...empty, wbs: { count: 4, estimated: 4 }, projectEndDate: null })).toBeNull();
    expect(rule.evaluate({ ...empty, wbs: { count: 4, estimated: 4 }, projectEndDate: end })?.note).toContain("all 4 WBS tasks");
    expect(rule.evaluate({ ...empty, wbs: { count: 0, estimated: 0 }, projectEndDate: end })).toBeNull();
  });
  it("wbs needs at least one task", () => {
    expect(CHECKLIST_RULE_BY_ID.wbs.evaluate(empty)).toBeNull();
    expect(CHECKLIST_RULE_BY_ID.wbs.evaluate({ ...empty, wbs: { count: 1, estimated: 0 } })).not.toBeNull();
  });
  it("backlog-plan needs a dated milestone and a sprint with tasks", () => {
    const rule = CHECKLIST_RULE_BY_ID["backlog-plan"];
    expect(rule.evaluate({ ...empty, datedMilestones: 2 })).toBeNull();
    expect(rule.evaluate({ ...empty, sprintsWithTasks: 1 })).toBeNull();
    expect(rule.evaluate({ ...empty, datedMilestones: 2, sprintsWithTasks: 1 })).not.toBeNull();
  });
  it("prod-deploy uses the release date as the evidence date", () => {
    const date = new Date("2026-11-20");
    expect(CHECKLIST_RULE_BY_ID["prod-deploy"].evaluate(empty)).toBeNull();
    const r = CHECKLIST_RULE_BY_ID["prod-deploy"].evaluate({ ...empty, prodDeploy: { version: "1.0.0", date } });
    expect(r?.date).toBe(date);
    expect(r?.note).toContain("1.0.0");
  });
});

describe("isAutoSnapshot", () => {
  it("accepts a stored snapshot and rejects junk", () => {
    expect(isAutoSnapshot({ status: "NOT_STARTED", actualDate: null, link: null, notes: null })).toBe(true);
    expect(isAutoSnapshot({ status: "IN_PROGRESS", actualDate: "2026-12-01T00:00:00.000Z", link: "https://x", notes: "n" })).toBe(true);
    expect(isAutoSnapshot(null)).toBe(false);
    expect(isAutoSnapshot({ actualDate: null })).toBe(false);
  });
});
