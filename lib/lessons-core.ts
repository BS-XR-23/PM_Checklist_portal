// Lessons learned (roadmap P5.6): their tags, who reads them, and which ones
// suit a new project. Pure — tested in lessons-core.test.ts; lib/lessons.ts
// loads them.
import type { Role } from "@prisma/client";
import { UserError } from "@/lib/user-error";

export const LESSON_TAGS = ["ESTIMATION", "CLIENT", "TECHNICAL", "TEAM", "PROCESS"] as const;
export type LessonTag = (typeof LESSON_TAGS)[number];
export const LESSON_TAG_LABELS: Record<LessonTag, string> = {
  ESTIMATION: "Estimation",
  CLIENT: "Client",
  TECHNICAL: "Technical",
  TEAM: "Team",
  PROCESS: "Process",
};
export const isLessonTag = (v: unknown): v is LessonTag => (LESSON_TAGS as readonly unknown[]).includes(v);

export const MAX_LESSON_LENGTH = 2000;

/** Lessons cross projects, so only the people who run or oversee projects read them. */
export const canViewLessons = (role: Role) => role === "ADMIN" || role === "TPM" || role === "PROGRAM_MANAGER" || role === "PM";

export type LessonInput = { text: string; tags: string[]; internal: boolean };

/** Checks what the browser sent. */
export function parseLesson(input: LessonInput): { text: string; tags: LessonTag[]; internal: boolean } {
  const text = String(input.text ?? "").trim();
  if (!text) throw new UserError("Write the lesson first.");
  if (text.length > MAX_LESSON_LENGTH) throw new UserError(`Keep a lesson under ${MAX_LESSON_LENGTH.toLocaleString("en-US")} characters, or split it in two.`);
  const given = Array.isArray(input.tags) ? input.tags : [];
  const tags = LESSON_TAGS.filter((t) => given.includes(t));
  if (tags.length === 0) throw new UserError("Pick at least one tag, so others can find it.");
  return { text, tags, internal: input.internal === true };
}

export type LessonProject = {
  id: string;
  clientId: string | null;
  projectType: string | null;
  practiceArea: string | null;
  technology: string | null;
};

export type LessonFilter = { q: string; tag: string; type: string };

/** Every word somewhere in the lesson or its project; tag "NONE" finds the ones still without a tag. */
export function matchesLesson(l: { text: string; tags: string[]; projectName: string; clientName: string | null; projectType: string | null; technology: string | null }, f: LessonFilter): boolean {
  if (f.tag === "NONE" ? l.tags.length > 0 : f.tag && !l.tags.includes(f.tag)) return false;
  if (f.type && l.projectType !== f.type) return false;
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = [l.text, l.projectName, l.clientName, l.technology].filter(Boolean).join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

// Words that say nothing about the technology by themselves.
const COMMON_WORDS = new Set(["and", "the", "for", "with", "app", "web", "mobile", "platform", "sdk", "api"]);
const techWords = (s: string | null) => new Map((s ?? "").split(/[^A-Za-z]+/).filter((w) => w.length >= 3 && !COMMON_WORDS.has(w.toLowerCase())).map((w) => [w.toLowerCase(), w] as const));

/** How alike two projects are, and why, in words. Below 2 isn't similar: a practice area alone covers half the company. */
export function similarity(a: LessonProject, b: LessonProject, typeLabel: (t: string) => string = (t) => t): { score: number; why: string[] } {
  let score = 0;
  const why: string[] = [];
  if (a.clientId && a.clientId === b.clientId) {
    score += 3;
    why.push("same client");
  }
  if (a.projectType && a.projectType === b.projectType) {
    score += 2;
    why.push(`${typeLabel(a.projectType)} project`);
  }
  const ours = techWords(a.technology);
  const shared = Array.from(techWords(b.technology).entries()).filter(([k]) => ours.has(k));
  if (shared.length > 0) {
    score += 2;
    why.push(`uses ${shared.map(([, w]) => w).join(" ")}`);
  }
  const area = a.practiceArea?.trim().toLowerCase();
  if (area && area === b.practiceArea?.trim().toLowerCase()) score += 1;
  return { score, why };
}

/** The lessons that suit a project best: the most alike projects first, then the newest, at most two from one project. */
export function suggestLessons<L extends { createdAt: Date; project: LessonProject }>(
  project: LessonProject,
  lessons: L[],
  limit: number,
  typeLabel?: (t: string) => string
): { lesson: L; why: string[] }[] {
  const ranked = lessons
    .filter((l) => l.project.id !== project.id)
    .map((lesson) => ({ lesson, ...similarity(project, lesson.project, typeLabel) }))
    .filter((r) => r.score >= 2)
    .sort((a, b) => b.score - a.score || b.lesson.createdAt.getTime() - a.lesson.createdAt.getTime());
  const perProject = new Map<string, number>();
  const out: { lesson: L; why: string[] }[] = [];
  for (const r of ranked) {
    const n = perProject.get(r.lesson.project.id) ?? 0;
    if (n >= 2) continue;
    perProject.set(r.lesson.project.id, n + 1);
    out.push({ lesson: r.lesson, why: r.why });
    if (out.length === limit) break;
  }
  return out;
}
