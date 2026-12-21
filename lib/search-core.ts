import type { Role } from "@prisma/client";
import { canViewClientPages } from "@/lib/client-summary";
import { canViewPresales } from "@/lib/presales-pipeline";
import { canViewPersonRegistry } from "@/lib/resourcing-rbac";

// Global search (roadmap P5.1). Pure: which types a role may search, how a
// query is read, and how results are ranked. lib/search.ts runs the queries.

export type SearchType = "project" | "deal" | "client" | "person";

export type SearchHit = {
  id: string;
  label: string;
  /** Second line, e.g. "Acme Ltd. · Proposal". */
  detail: string | null;
  /** Small tag for something no longer live, e.g. "Archived", "Lost". */
  tag: string | null;
  href: string;
};

export type SearchGroup = { type: SearchType; hits: SearchHit[]; /** Matches beyond the ones listed. */ more: number };
export type SearchResponse = { q: string; groups: SearchGroup[] };

/** A row to rank: the hit, plus the other text it can be found by. */
export type SearchCandidate = SearchHit & { also: (string | null | undefined)[] };

export const SEARCH_TYPE_LABELS: Record<SearchType, string> = { project: "Projects", deal: "Deals", client: "Clients", person: "People" };

export const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 100;
const MAX_WORDS = 6;
export const HITS_PER_GROUP = 6;

/**
 * The types a role may search: the same checks as the pages the results open
 * (/presales, /clients, /admin/people). Everyone can search projects, limited
 * to the ones they can open (lib/project-visibility.ts).
 */
export function searchableTypes(role: Role): SearchType[] {
  const types: SearchType[] = ["project"];
  if (canViewPresales(role)) types.push("deal");
  if (canViewClientPages(role)) types.push("client");
  if (canViewPersonRegistry(role)) types.push("person");
  return types;
}

/** "Search projects, deals and people…" for what this role can search. */
export function searchPlaceholder(role: Role): string {
  const names = searchableTypes(role).map((t) => SEARCH_TYPE_LABELS[t].toLowerCase());
  const last = names.pop();
  return `Search ${names.length ? `${names.join(", ")} and ${last}` : last}…`;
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

/**
 * Ranks each type's rows, keeps the first few, and puts the type with the best
 * match first (ties keep the order given), so Enter opens the closest result.
 * With equal matches, live comes before archived or closed, then by name.
 */
export function rankGroups(rows: { type: SearchType; candidates: SearchCandidate[] }[], words: string[]): SearchGroup[] {
  return rows
    .map(({ type, candidates }) => {
      const scored = candidates
        .map((c) => ({ c, score: matchScore(c.label, c.also, words) }))
        .filter((s): s is { c: SearchCandidate; score: number } => s.score !== null)
        .sort((a, b) => a.score - b.score || Number(!!a.c.tag) - Number(!!b.c.tag) || a.c.label.localeCompare(b.c.label));
      const hits = scored.slice(0, HITS_PER_GROUP).map(({ c }) => ({ id: c.id, label: c.label, detail: c.detail, tag: c.tag, href: c.href }));
      return { type, hits, more: scored.length - hits.length, best: scored[0]?.score ?? Infinity };
    })
    .filter((g) => g.hits.length > 0)
    .sort((a, b) => a.best - b.best)
    .map(({ type, hits, more }) => ({ type, hits, more }));
}
