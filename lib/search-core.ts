import type { AccessSubject } from "@/lib/access-core";
import { canViewClientPages } from "@/lib/client-summary";
import { canViewPresales } from "@/lib/presales-pipeline";
import { canViewPersonRegistry } from "@/lib/resourcing-rbac";

// Global search (roadmap P5.1). Pure: which types a role may search, how a
// query is read, and how results are ranked. lib/search.ts runs the queries.

export type SearchType = "project" | "deal" | "client" | "person" | "risk" | "cr" | "task";

export type SearchHit = {
  id: string;
  label: string;
  /** Second line, e.g. "Acme Ltd. · Proposal". */
  detail: string | null;
  /** Small tag for something no longer live, e.g. "Archived", "Lost". */
  tag: string | null;
  href: string;
};

export type SearchGroup = { type: SearchType; hits: SearchHit[]; /** Matches beyond the ones listed. */ more: number; /** There may be even more: the query stopped at its row limit. */ moreAtLeast: boolean };
export type SearchResponse = { q: string; groups: SearchGroup[] };

/** A row to rank: the hit, plus the other text it can be found by. */
export type SearchCandidate = SearchHit & {
  also: (string | null | undefined)[];
  /** Ranked on this instead of the label, when the label is only an excerpt. */
  fullLabel?: string;
};

export const SEARCH_TYPE_LABELS: Record<SearchType, string> = { project: "Projects", deal: "Deals", client: "Clients", person: "People", risk: "Risks & issues", cr: "Change requests", task: "Tasks" };

export const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 100;
const MAX_WORDS = 6;
export const HITS_PER_GROUP = 5;

/**
 * The types someone may search: the same checks as the pages the results open
 * (/presales, /clients, /admin/people). Everyone can search projects and what's
 * in them, limited to the projects and modules they can open: that depends on
 * their memberships, so lib/search.ts checks it.
 */
export function searchableTypes(who: AccessSubject): SearchType[] {
  const types: SearchType[] = ["project"];
  if (canViewPresales(who)) types.push("deal");
  if (canViewClientPages(who)) types.push("client");
  if (canViewPersonRegistry(who)) types.push("person");
  types.push("risk", "cr", "task");
  return types;
}

/** The search box's hint. Outside the delivery team, what else can be found varies by project, so it only promises projects. */
export function searchPlaceholder(who: AccessSubject): string {
  return canViewPresales(who) ? "Search projects, deals, people, tasks…" : "Search your projects…";
}

/** Trims and collapses spaces, so "  vr   campus " and "vr campus" are one query. */
export function cleanQuery(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH).trim();
}

/** The query's words, lower case, each once. Empty when it's too short to search. */
export function queryWords(raw: string | null | undefined): string[] {
  const q = cleanQuery(raw).toLowerCase();
  if (q.length < MIN_QUERY_LENGTH) return [];
  return Array.from(new Set(q.split(" "))).slice(0, MAX_WORDS);
}

/** Prisma's `contains` passes % and _ to LIKE as wildcards; this makes them ordinary characters. */
export function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, "\\$&");
}

const LETTER_OR_DIGIT = new RegExp("[\\p{L}\\p{N}]", "u");

const startsAWord = (text: string, word: string) => {
  for (let i = text.indexOf(word); i !== -1; i = text.indexOf(word, i + 1)) {
    if (i === 0 || !LETTER_OR_DIGIT.test(text[i - 1])) return true;
  }
  return false;
};

/** Lower is a better match; null when a word is in none of the text. */
export function matchScore(label: string, also: (string | null | undefined)[], words: string[]): number | null {
  if (words.length === 0) return null;
  const name = label.toLowerCase();
  const rest = also.filter((t): t is string => !!t).map((t) => t.toLowerCase());
  if (!words.every((w) => name.includes(w) || rest.some((t) => t.includes(w)))) return null;
  const phrase = words.join(" ");
  if (name === phrase) return 0;
  if (name.startsWith(phrase)) return 1;
  if (words.every((w) => startsAWord(name, w))) return 2;
  if (words.every((w) => name.includes(w))) return 3;
  return 4; // found through the client, title, email…
}

/** One line of a long text, cut to about `max` characters around the first word found, so the match is in view. */
export function excerpt(text: string, words: string[], max = 140): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= max) return line;
  const lower = line.toLowerCase();
  const at = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0), line.length);
  const start = at === line.length || at < max / 2 ? 0 : Math.min(at - 30, line.length - max);
  return `${start > 0 ? "…" : ""}${line.slice(start, start + max).trim()}${start + max < line.length ? "…" : ""}`;
}

/**
 * Ranks each type's rows, keeps the first few, and puts the type with the best
 * match first (ties keep the order given), so Enter opens the closest result.
 * With equal matches, live comes before archived or closed, then by name.
 */
export function rankGroups(rows: { type: SearchType; candidates: SearchCandidate[]; capped?: boolean }[], words: string[]): SearchGroup[] {
  return rows
    .map(({ type, candidates, capped = false }) => {
      const scored = candidates
        .map((c) => ({ c, score: matchScore(c.fullLabel ?? c.label, c.also, words) }))
        .filter((s): s is { c: SearchCandidate; score: number } => s.score !== null)
        .sort((a, b) => a.score - b.score || Number(!!a.c.tag) - Number(!!b.c.tag) || a.c.label.localeCompare(b.c.label));
      const hits = scored.slice(0, HITS_PER_GROUP).map(({ c }) => ({ id: c.id, label: c.label, detail: c.detail, tag: c.tag, href: c.href }));
      return { type, hits, more: scored.length - hits.length, moreAtLeast: capped, best: scored[0]?.score ?? Infinity };
    })
    .filter((g) => g.hits.length > 0)
    .sort((a, b) => a.best - b.best)
    .map(({ type, hits, more, moreAtLeast }) => ({ type, hits, more, moreAtLeast }));
}
