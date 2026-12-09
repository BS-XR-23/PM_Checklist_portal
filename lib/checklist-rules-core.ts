// Auto-complete rules: which checklist items the portal can tick by itself
// because the evidence already lives in the portal. Pure (no DB) — tested in
// checklist-rules-core.test.ts; lib/checklist-rules.ts gathers the facts and
// applies the results.
//
// A rule only ever completes an item; it never reopens one. Completion is
// signed by the system account, carries its evidence (date, link, note), can
// be undone by the PM, and an undone item is never auto-completed again.
// UAT sign-off (QMS Q38) follows the Releases tab through lib/uat-signoff.ts.

export type RuleFacts = {
  /** PM Plan charter + methodology sections: filled vs total fields. */
  pmPlan: { charterFilled: number; charterTotal: number; methodFilled: number; methodTotal: number } | null;
  /** WBS tasks: how many, and how many carry a story-point estimate. */
  wbs: { count: number; estimated: number };
  projectEndDate: Date | null;
  /** Milestones with a planned date, and sprints that have tasks in them. */
  datedMilestones: number;
  sprintsWithTasks: number;
  /** Newest deployed production release, if any. */
  prodDeploy: { version: string; date: Date | null } | null;
};

export type RuleItem = { type: string; qmsRefs: string[]; status: string; isRecurring: boolean; autoOptOut: boolean };

export type RuleResult = { date: Date | null; path: string; note: string };

export type ChecklistRule = {
  id: string;
  /** Short wording for the badge tooltip and the docs. */
  label: string;
  /** The checklist type and the QMS reference that identify the item. */
  type: string;
  qmsRef: string;
  /** Null while the evidence isn't there yet. */
  evaluate: (facts: RuleFacts) => RuleResult | null;
};

export const CHECKLIST_RULES: ChecklistRule[] = [
  {
    id: "pm-plan",
    label: "PM Plan charter and methodology are complete",
    type: "PM",
    qmsRef: "Q4",
    evaluate: (f) =>
      f.pmPlan &&
      f.pmPlan.charterTotal > 0 &&
      f.pmPlan.charterFilled >= f.pmPlan.charterTotal &&
      f.pmPlan.methodTotal > 0 &&
      f.pmPlan.methodFilled >= f.pmPlan.methodTotal
        ? { date: null, path: "pm-plan", note: "Completed automatically: the PM Plan's charter and methodology sections are filled in." }
        : null,
  },
  {
    id: "estimation",
    label: "Every WBS task is estimated and the project has an end date",
    type: "PM",
    qmsRef: "Q5",
    evaluate: (f) =>
      f.wbs.count > 0 && f.wbs.estimated === f.wbs.count && f.projectEndDate
        ? { date: null, path: "delivery/tasks", note: `Completed automatically: all ${f.wbs.count} WBS tasks have story points and the project has an end date.` }
        : null,
  },
  {
    id: "wbs",
    label: "The WBS is loaded into the portal",
    type: "PM",
    qmsRef: "Q9",
    evaluate: (f) =>
      f.wbs.count > 0 ? { date: null, path: "delivery/tasks", note: `Completed automatically: the WBS (${f.wbs.count} tasks) is in Delivery → Tasks.` } : null,
  },
  {
    id: "backlog-plan",
    label: "Milestones are dated and a sprint has tasks",
    type: "PM",
    qmsRef: "Q7",
    evaluate: (f) =>
      f.datedMilestones > 0 && f.sprintsWithTasks > 0
        ? {
            date: null,
            path: "delivery/sprints",
            note: `Completed automatically: ${f.datedMilestones} dated milestone(s) and ${f.sprintsWithTasks} sprint(s) with tasks.`,
          }
        : null,
  },
  {
    id: "prod-deploy",
    label: "A production release is marked Deployed",
    type: "DEVOPS",
    qmsRef: "Q39",
    evaluate: (f) =>
      f.prodDeploy
        ? { date: f.prodDeploy.date, path: "delivery/releases", note: `Completed automatically: production release ${f.prodDeploy.version} is marked Deployed.` }
        : null,
  },
];

export const CHECKLIST_RULE_BY_ID: Record<string, ChecklistRule> = Object.fromEntries(CHECKLIST_RULES.map((r) => [r.id, r]));

/** Items completed by an integration rather than a rule (Phase 4); same System badge and Undo. */
export const INTEGRATION_RULE_LABELS: Record<string, string> = {
  "ms-workspace": "the project's Teams channel and SharePoint folder were created from the portal",
  "pipeline-scan": "the release pipeline uploaded a security scan report",
};

/** What completed an item automatically, in words. */
export function autoRuleLabel(rule: string): string {
  return CHECKLIST_RULE_BY_ID[rule]?.label ?? INTEGRATION_RULE_LABELS[rule] ?? "a portal rule";
}

/** The rule that may complete this item, if any — only open, one-off items the PM hasn't opted out of. */
export function ruleForItem(item: RuleItem): ChecklistRule | null {
  if (item.isRecurring || item.autoOptOut) return null;
  if (item.status === "COMPLETED" || item.status === "NOT_APPLICABLE") return null;
  return CHECKLIST_RULES.find((r) => r.type === item.type && item.qmsRefs.includes(r.qmsRef)) ?? null;
}

/** What the item looked like before a rule completed it — restored by Undo. */
export type AutoSnapshot = { status: string; actualDate: string | null; link: string | null; notes: string | null };

export function isAutoSnapshot(value: unknown): value is AutoSnapshot {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return typeof v.status === "string" && (v.actualDate === null || typeof v.actualDate === "string");
}
