// The first-week steps of a new project (roadmap P5.4): Setup → Team →
// Milestones → PM Plan. Pure — tested in first-week-core.test.ts;
// lib/first-week.ts loads the numbers.
//
// Nothing is ticked by hand: each part is done when the project's own data
// says so, so the bar can't disagree with the page it points at.

import { CHARTER_FIELDS } from "@/lib/pm-plan-rules";

export type FirstWeekStepId = "setup" | "team" | "milestones" | "plan";

/** The steps show for this long after a project is created. Older projects never get them. */
export const FIRST_WEEK_DAYS = 30;

export type FirstWeekData = {
  startDate: Date | null;
  endDate: Date | null;
  projectType: string | null;
  /** Not-started checklist items Setup could give a date. */
  undatedItems: number;
  pmFilled: boolean;
  /** Someone other than the PM is on the staffing plan. */
  hasTeam: boolean;
  /** Roles on the plan nobody fills, the Project Manager left out. */
  unfilledRoles: string[];
  contractValue: number;
  /** Client milestones, the N/A ones left out. */
  milestones: { dated: boolean; owned: boolean }[];
  /** 1 = 100% of the contract is on milestones. */
  allocatedPct: number;
  rationaleFilled: boolean;
  charterFilled: number;
  /** Stakeholder rows linked to a person. */
  stakeholdersLinked: number;
};

export type FirstWeekPart = { done: boolean; text: string };
export type FirstWeekStep = { id: FirstWeekStepId; title: string; href: string; parts: FirstWeekPart[]; done: boolean; left: string[] };
export type FirstWeek = { steps: FirstWeekStep[]; stepsDone: number; pct: number; done: boolean; next: FirstWeekStep | null };

export function inFirstWeek(project: { createdAt: Date; status: string }, now: Date = new Date()): boolean {
  return project.status === "ACTIVE" && now.getTime() - project.createdAt.getTime() < FIRST_WEEK_DAYS * 86_400_000;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function firstWeek(d: FirstWeekData): FirstWeek {
  const hasDates = !!d.startDate && !!d.endDate;
  const undatedMilestones = d.milestones.filter((m) => !m.dated).length;
  const unownedMilestones = d.milestones.filter((m) => !m.owned).length;
  const hasMilestones = d.milestones.length > 0;
  const pct = Math.round(d.allocatedPct * 100);

  const steps: Omit<FirstWeekStep, "done" | "left">[] = [
    {
      id: "setup",
      title: "Setup",
      href: "/setup",
      parts: [
        { done: hasDates, text: "Set the start and end dates" },
        { done: !!d.projectType, text: "Pick the project type" },
        {
          done: hasDates && d.undatedItems === 0,
          text: d.undatedItems > 0 ? `Fill the empty dates on ${count(d.undatedItems, "checklist item")}` : "Give the checklist items their dates",
        },
      ],
    },
    {
      id: "team",
      title: "Team",
      href: "/resourcing",
      parts: [
        { done: d.pmFilled, text: "Fill the Project Manager role" },
        { done: d.hasTeam, text: "Add the people who work on the project" },
        // An empty plan has no unfilled roles, which isn't the same as a staffed one.
        {
          done: d.unfilledRoles.length === 0 && (d.pmFilled || d.hasTeam),
          text: d.unfilledRoles.length > 0 ? `Fill or remove ${d.unfilledRoles.join(", ")}` : "Fill every role on the plan",
        },
      ],
    },
    {
      id: "milestones",
      title: "Milestones",
      href: "/milestones",
      parts: [
        { done: hasMilestones, text: "Add the client milestones" },
        { done: hasMilestones && undatedMilestones === 0, text: undatedMilestones > 0 ? `Give ${count(undatedMilestones, "milestone")} a planned date` : "Give each milestone a planned date" },
        { done: hasMilestones && unownedMilestones === 0, text: unownedMilestones > 0 ? `Give ${count(unownedMilestones, "milestone")} an owner` : "Give each milestone an owner" },
        // No contract value (an internal project) means there is no payment to split.
        ...(d.contractValue > 0
          ? [{ done: Math.round(d.allocatedPct * 1000) === 1000, text: `Split 100% of the contract across the milestones (now ${pct}%)` }]
          : []),
      ],
    },
    {
      id: "plan",
      title: "PM Plan",
      href: "/pm-plan",
      parts: [
        { done: d.rationaleFilled, text: "Write the rationale" },
        { done: d.charterFilled >= CHARTER_FIELDS.length, text: `Fill the charter (${d.charterFilled} of ${CHARTER_FIELDS.length} fields)` },
        // Not every row: a sponsor or client contact isn't in People, so can't be linked.
        { done: d.stakeholdersLinked > 0, text: "Link the stakeholders who are BS23 people" },
      ],
    },
  ];

  const out = steps.map((s) => ({ ...s, done: s.parts.every((p) => p.done), left: s.parts.filter((p) => !p.done).map((p) => p.text) }));
  const parts = out.flatMap((s) => s.parts);
  const partsDone = parts.filter((p) => p.done).length;
  return {
    steps: out,
    stepsDone: out.filter((s) => s.done).length,
    // Rounded down, so 100% only ever means finished.
    pct: Math.floor((partsDone / parts.length) * 100),
    done: partsDone === parts.length,
    next: out.find((s) => !s.done) ?? null,
  };
}
