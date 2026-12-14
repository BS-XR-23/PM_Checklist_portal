import { z } from "zod";
import { mentionsCurrency } from "@/lib/sprint-note-ai";

// A one-line sprint goal suggested by the in-browser model from the
// sprint's task titles (plan section 8, item 5). The model writes three
// options; code checks and tidies them; the PM picks one (or none) and can
// still edit it. Pure and browser-safe — tested in sprint-goal-ai.test.ts.

/** Task titles sent to the model: plenty for a goal, small enough for a 4k context. */
export const MAX_GOAL_TASKS = 40;
/** The goal field's limit (setSprintGoal). Suggestions are kept much shorter. */
export const MAX_GOAL_CHARS = 160;
/** The prompt asks for 6-16 words; a little slack before a suggestion is dropped as too long. */
export const MAX_GOAL_WORDS = 18;

export const SPRINT_GOAL_SCHEMA = {
  type: "object",
  properties: { goals: { type: "array", items: { type: "string" } } },
  required: ["goals"],
} as const;

export const SPRINT_GOAL_PROMPT = [
  "You suggest a sprint goal for a software team: one line saying what the sprint delivers.",
  'Reply with JSON only: {"goals":["...","...","..."]} with three different options.',
  "Rules for each goal:",
  "- One sentence of 6 to 16 words, starting with a verb (Deliver, Complete, Enable, Release, Build).",
  "- Say the outcome: what users will be able to do, or what will be ready. Name the main features, not every task.",
  "- Use only the tasks given. No numbers, dates, story points, people's names or money.",
  "- Plain words for the client; no technical jargon, no quotes, no trailing full stop.",
  "- No filler words such as seamless, efficient, robust or enhanced; at most three features in a goal.",
  "Example tasks: Login with OTP; Forgot password; Profile page; Edit profile photo; Push notification setup",
  'Example answer: {"goals":["Enable patients to sign in securely and manage their profile","Deliver sign-in, password recovery and profile management","Complete secure sign-in and the patient profile, with notifications set up"]}',
].join("\n");

export function sprintGoalMessages(sprintName: string, titles: string[]): { role: "system" | "user"; content: string }[] {
  const shown = titles.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  const list = shown.slice(0, MAX_GOAL_TASKS).map((t) => `- ${t}`);
  if (shown.length > MAX_GOAL_TASKS) list.push(`- …and ${shown.length - MAX_GOAL_TASKS} more`);
  return [
    { role: "system", content: SPRINT_GOAL_PROMPT },
    { role: "user", content: `Sprint: ${sprintName}\nTasks:\n${list.join("\n")}` },
  ];
}

const answerSchema = z.object({ goals: z.array(z.string()) });
// A number on its own, not part of a name like "OAuth2" or "3D".
const NUMBER = /(?<![A-Za-z\d.])\d+(?:[.,]\d+)?(?![A-Za-z\d])/g;
// Claims a goal can't make: every task, or a date.
const CLAIM = /\ball (?:the )?(?:tasks|work|items|stories)\b|\beverything\b|\b(?:by|before|on) (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|the end|next week)\b|\bon (?:time|schedule)\b/i;

/** One suggestion, tidied: label, quotes, markdown and the trailing full stop removed. Empty if unusable. */
export function tidyGoal(goal: string, titles: string[]): string {
  const known = new Set((titles.join(" ").match(NUMBER) ?? []).map(Number));
  const g = goal
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")
    .replace(/^\s*(?:sprint goal|goal|option \d+)\s*[:\-–]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/[.;:,]+$/, "")
    .trim();
  const words = g.split(" ").filter(Boolean).length;
  if (words < 3 || words > MAX_GOAL_WORDS || g.length > MAX_GOAL_CHARS) return "";
  // A list of features rather than a goal.
  if ((g.match(/,/g) ?? []).length > 3) return "";
  if (mentionsCurrency(g) || CLAIM.test(g)) return "";
  if ((g.match(NUMBER) ?? []).some((n) => !known.has(Number(n)))) return "";
  return g.charAt(0).toUpperCase() + g.slice(1);
}

/**
 * The model's three options, checked and tidied: a goal that's too short or
 * too long, a list of features (more than three commas), names a number not in the task titles, money, or a claim the
 * goal can't make ("all tasks", "by Friday") is dropped; repeats removed.
 * Throws if none is left (the page retries once).
 */
export function parseGoalAnswer(answer: string, titles: string[]): string[] {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model didn't answer with JSON.");
  const { goals } = answerSchema.parse(JSON.parse(answer.slice(start, end + 1)));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of goals) {
    const g = tidyGoal(raw, titles);
    const key = g.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!g || seen.has(key)) continue;
    seen.add(key);
    out.push(g);
    if (out.length === 3) break;
  }
  if (out.length === 0) throw new Error("No usable goal came back.");
  return out;
}
