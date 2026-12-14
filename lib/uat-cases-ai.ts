import { z } from "zod";
import { normalizeTaskTitle } from "@/lib/format";

// AI-drafted UAT test cases from WBS tasks (plan section 8, item 3).
//
// The small in-browser model does one easy job per call: write 1-4 user
// acceptance test cases for ONE WBS task, from its title and, if the PM
// pasted it, the requirement text. Code does the rest: checking the answer,
// numbering steps, dropping repeats and cases already on the project. The
// PM reviews every case before saving. Pure and browser-safe — tested in
// uat-cases-ai.test.ts.

export const UAT_PRIORITIES = ["High", "Medium", "Low"] as const;
export type UatPriority = (typeof UAT_PRIORITIES)[number];

/** The requirement text the PM pastes for one task: ~900 tokens, so prompt + answer fit a 4k context. */
export const MAX_REQUIREMENT_CHARS = 3500;

export type UatSourceTask = { id: string; wbsNumber: string; title: string; milestoneId: string | null; requirement?: string };

export const UAT_SCHEMA = {
  type: "object",
  properties: {
    cases: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          preconditions: { type: "string" },
          steps: { type: "array", items: { type: "string" } },
          expectedResult: { type: "string" },
          priority: { type: "string", enum: UAT_PRIORITIES },
        },
        required: ["title", "preconditions", "steps", "expectedResult", "priority"],
      },
    },
  },
  required: ["cases"],
} as const;

export const UAT_SYSTEM_PROMPT = [
  "You write user acceptance test (UAT) cases: checks the client's users run to accept a feature.",
  "Reply with JSON only, in this shape:",
  '{"cases":[{"title":"...","preconditions":"...","steps":["...","..."],"expectedResult":"...","priority":"High"}]}',
  "Rules:",
  "- Write 1 to 4 cases for the feature: the main success path first, then the most important failure or edge case.",
  "- Title: what is checked, 3-10 words (e.g. \"Book a free slot\").",
  "- Preconditions: what must be true before starting (e.g. \"Patient is logged in\"); empty if none.",
  "- Steps: 2-6 short actions a user takes in the app, each starting with a verb (\"Open\", \"Enter\", \"Tap\").",
  "- Expected result: what the user should see, in one or two sentences.",
  "- Priority: High for the main path or anything about money, security or data; Medium for other checks; Low for cosmetic ones.",
  "- Test only what the feature and its requirement say. Do not invent fields, limits or messages that aren't given.",
  "- Write for business users, not developers: no code, APIs or databases.",
  "Example. Feature: \"Login with password\". Requirement: \"Users log in with mobile number and password. After 5 failed attempts the account is locked for 15 minutes.\"",
  'Answer: {"cases":[{"title":"Log in with valid details","preconditions":"User has a registered account","steps":["Open the app","Enter the registered mobile number and password","Tap Log in"],"expectedResult":"The user is logged in and sees the home screen.","priority":"High"},{"title":"Account locks after 5 failed attempts","preconditions":"User has a registered account","steps":["Open the app","Enter the mobile number with a wrong password","Tap Log in five times"],"expectedResult":"The account is locked and the user is told to try again in 15 minutes.","priority":"High"}]}',
].join("\n");

export function uatMessages(task: Pick<UatSourceTask, "title" | "requirement">): { role: "system" | "user"; content: string }[] {
  const req = (task.requirement ?? "").trim().slice(0, MAX_REQUIREMENT_CHARS);
  return [
    { role: "system", content: UAT_SYSTEM_PROMPT },
    { role: "user", content: `Feature: "${task.title.trim()}"${req ? `\nRequirement: "${req}"` : "\nRequirement: (none given; test the feature as its title describes)"}` },
  ];
}

export type ExtractedCase = { title: string; preconditions: string; steps: string[]; expectedResult: string; priority: UatPriority };

const answerSchema = z.object({
  cases: z.array(
    z.object({
      title: z.string(),
      preconditions: z.string().optional().nullable(),
      steps: z.union([z.array(z.string()), z.string()]).optional().nullable(),
      expectedResult: z.string().optional().nullable(),
      priority: z.string().optional().nullable(),
    })
  ),
});

const tidy = (s: string | null | undefined, max: number) =>
  (s ?? "")
    .replace(/\s+/g, " ")
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .trim()
    .slice(0, max);

/** Steps as a clean list: numbering and bullets the model added removed, blanks dropped, at most 10. */
function tidySteps(steps: string[] | string | null | undefined): string[] {
  const list = Array.isArray(steps) ? steps : (steps ?? "").split(/\n|(?:^|\s)(?=\d+[.)]\s)/);
  return list
    .map((s) => tidy(s, 300).replace(/^(?:step\s*)?\d+[.):]?\s+|^[-*•]\s+/i, "").trim())
    .filter(Boolean)
    .slice(0, 10);
}

/**
 * The model's answer, checked and tidied. Throws if it isn't the expected
 * JSON (the page retries once, then reports the task as failed). A case
 * with no title or no steps is dropped; an odd priority becomes Medium.
 */
export function parseUatAnswer(answer: string): ExtractedCase[] {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model didn't answer with JSON.");
  const parsed = answerSchema.parse(JSON.parse(answer.slice(start, end + 1)));
  const seen = new Set<string>();
  const out: ExtractedCase[] = [];
  for (const c of parsed.cases) {
    const title = tidy(c.title, 200).replace(/[.;:]+$/, "");
    const steps = tidySteps(c.steps);
    const key = normalizeTaskTitle(title);
    if (!title || steps.length === 0 || seen.has(key)) continue;
    seen.add(key);
    const p = tidy(c.priority, 10).toLowerCase();
    out.push({
      title,
      preconditions: tidy(c.preconditions, 500).replace(/^(none|n\/a|-)\.?$/i, ""),
      steps,
      expectedResult: tidy(c.expectedResult, 1000),
      priority: p === "high" ? "High" : p === "low" ? "Low" : "Medium",
    });
    if (out.length === 4) break;
  }
  if (out.length === 0) throw new Error("The model's answer had no usable test case.");
  return out;
}

export type DraftCase = ExtractedCase & {
  key: string;
  include: boolean;
  /** Why the PM should look harder at this case (shown on the review screen). */
  flags: string[];
  /** The WBS task it tests, and that task's milestone (carried to the UAT case). */
  taskId: string;
  taskLabel: string;
  milestoneId: string | null;
  /** Already a UAT case on this project with this title: starts unticked. */
  duplicate: boolean;
};

/** "1.2 Login with password": how a task is named on the review screen. */
export const uatTaskLabel = (task: Pick<UatSourceTask, "wbsNumber" | "title">) => `${task.wbsNumber.trim() ? `${task.wbsNumber.trim()} ` : ""}${task.title.trim()}`;

/**
 * The saved case's Scenario: which WBS task it tests. The draft page reads
 * it back to show which tasks already have cases.
 */
export const uatScenarioFor = (task: Pick<UatSourceTask, "wbsNumber" | "title">) => `WBS task: ${uatTaskLabel(task)}`.slice(0, 400);

export const FLAG_NO_REQUIREMENT = "No requirement given: the steps are the model's guesses";
export const FLAG_SAME_EXPECTED = "Same expected result as another case for this task: check it";

/**
 * Draft cases in task order; a title already on the project, or repeated
 * across tasks, starts unticked. Flags what a small model tends to get
 * wrong: cases written from a title alone, and an expected result copied
 * from the case before (seen when tried on a sample SRS).
 */
export function buildUatDraft(
  results: { task: Pick<UatSourceTask, "id" | "wbsNumber" | "title" | "milestoneId" | "requirement">; cases: ExtractedCase[] }[],
  existingTitles: string[]
): DraftCase[] {
  const existing = new Set(existingTitles.map(normalizeTaskTitle));
  const seen = new Set<string>();
  let n = 0;
  return results.flatMap(({ task, cases }) => {
    const expectedCount = new Map<string, number>();
    for (const c of cases) {
      const k = normalizeTaskTitle(c.expectedResult);
      if (k) expectedCount.set(k, (expectedCount.get(k) ?? 0) + 1);
    }
    return cases.map((c) => {
      const key = normalizeTaskTitle(c.title);
      const duplicate = existing.has(key) || seen.has(key);
      seen.add(key);
      const flags: string[] = [];
      if (!(task.requirement ?? "").trim()) flags.push(FLAG_NO_REQUIREMENT);
      if ((expectedCount.get(normalizeTaskTitle(c.expectedResult)) ?? 0) > 1) flags.push(FLAG_SAME_EXPECTED);
      return {
        ...c,
        key: `c${++n}`,
        include: !duplicate,
        flags,
        taskId: task.id,
        taskLabel: uatTaskLabel(task),
        milestoneId: task.milestoneId,
        duplicate,
      };
    });
  });
}

/** Steps as stored on a UAT case: one numbered step per line. */
export const formatSteps = (steps: string[]) => steps.map((s, i) => `${i + 1}. ${s}`).join("\n");

/** And back, for editing a draft's steps in one text box. */
export const parseStepsText = (text: string) => tidySteps(text.split("\n"));
