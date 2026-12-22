// Sprint retro: formats, limits and the closing summary. Pure (no DB) —
// tested in retro.test.ts. The PM side is app/projects/[projectId]/delivery/
// retros; the team fills the retro in through a private link, /retro/[token],
// without logging in.

import { UserError } from "@/lib/user-error";
import type { Role } from "@prisma/client";
import { can } from "@/lib/access-core";

export type RetroFormat = { key: string; label: string; columns: string[]; hint: string };

export const RETRO_FORMATS: RetroFormat[] = [
  { key: "went-well", label: "Went well / To improve / Ideas", columns: ["Went well", "To improve", "Ideas to try"], hint: "The classic: celebrate, fix, experiment." },
  { key: "start-stop-continue", label: "Start / Stop / Continue", columns: ["Start", "Stop", "Continue"], hint: "Good when the team needs to change habits." },
  { key: "4ls", label: "4Ls", columns: ["Liked", "Learned", "Lacked", "Longed for"], hint: "Good after a long or eventful sprint." },
  { key: "mad-sad-glad", label: "Mad / Sad / Glad", columns: ["Mad", "Sad", "Glad"], hint: "Good when morale or friction needs airing." },
];

export const RETRO_FORMAT_BY_KEY: Record<string, RetroFormat> = Object.fromEntries(RETRO_FORMATS.map((f) => [f.key, f]));

export const MAX_CARD_LENGTH = 500;
export const MAX_NAME_LENGTH = 60;
export const MAX_CARDS_PER_RETRO = 300;
export const MAX_VOTES_PER_PERSON = 3;
/** How long a new retro's link stays open, in hours (the PM can pick 1 to MAX_OPEN_HOURS). */
export const DEFAULT_OPEN_HOURS = 8;
export const MAX_OPEN_HOURS = 48;
export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 5;

/** Whole hours between 1 and MAX_OPEN_HOURS; anything missing or unreadable falls back to the default. */
export function clampOpenHours(hours: number | undefined): number {
  const n = Math.floor(Number(hours));
  if (!Number.isFinite(n)) return DEFAULT_OPEN_HOURS;
  return Math.min(Math.max(n, 1), MAX_OPEN_HOURS);
}

/** The link stays usable until it's closed or expires. */
export function isRetroOpen(retro: { closedAt: Date | null; expiresAt: Date }, now: Date = new Date()): boolean {
  return !retro.closedAt && retro.expiresAt.getTime() > now.getTime();
}

/** Cleans PM-entered column labels; falls back to the format's own. */
export function cleanColumns(columns: string[] | undefined, format: RetroFormat): string[] {
  const cleaned = (columns ?? []).map((c) => c.trim().slice(0, 40)).filter(Boolean);
  if (cleaned.length < MIN_COLUMNS) return format.columns;
  return cleaned.slice(0, MAX_COLUMNS);
}

/** Validates a card from the public page. Throws with a message the participant sees. */
export function cleanCard(input: { column: number; text: string; authorName?: string | null }, columnCount: number): { column: number; text: string; authorName: string | null } {
  const text = input.text.trim();
  if (!text) throw new UserError("Write something first.");
  if (text.length > MAX_CARD_LENGTH) throw new UserError(`Keep it under ${MAX_CARD_LENGTH} characters.`);
  if (!Number.isInteger(input.column) || input.column < 0 || input.column >= columnCount) throw new UserError("Pick a column.");
  const name = input.authorName?.trim().slice(0, MAX_NAME_LENGTH) || null;
  return { column: input.column, text, authorName: name };
}

export function cleanRating(rating: number): number {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new UserError("Pick 1 to 5.");
  return rating;
}

export type RetroSummary = {
  cards: number;
  participants: number;
  averageRating: number | null;
  ratings: number;
  topCards: { text: string; column: string; votes: number }[];
  actionItems: number;
};

/** The numbers kept when a retro is closed. */
export function summarizeRetro(input: {
  columns: string[];
  cards: { id: string; column: number; text: string; hidden: boolean; actionItemId: string | null }[];
  votes: { cardId: string; voterKey: string }[];
  ratings: { voterKey: string; rating: number }[];
  cardAuthors: string[]; // voter keys of whoever added cards
}): RetroSummary {
  const visible = input.cards.filter((c) => !c.hidden);
  const voteCount = new Map<string, number>();
  for (const v of input.votes) voteCount.set(v.cardId, (voteCount.get(v.cardId) ?? 0) + 1);
  const participants = new Set([...input.cardAuthors, ...input.votes.map((v) => v.voterKey), ...input.ratings.map((r) => r.voterKey)]);
  const topCards = visible
    .map((c) => ({ text: c.text, column: input.columns[c.column] ?? "", votes: voteCount.get(c.id) ?? 0 }))
    .filter((c) => c.votes > 0)
    .sort((a, b) => b.votes - a.votes)
    .slice(0, 5);
  const avg = input.ratings.length ? input.ratings.reduce((s, r) => s + r.rating, 0) / input.ratings.length : null;
  return {
    cards: visible.length,
    participants: participants.size,
    averageRating: avg == null ? null : Math.round(avg * 10) / 10,
    ratings: input.ratings.length,
    topCards,
    actionItems: input.cards.filter((c) => c.actionItemId).length,
  };
}

export function isRetroSummary(value: unknown): value is RetroSummary {
  return !!value && typeof value === "object" && typeof (value as RetroSummary).cards === "number";
}

/** Retros are the team's own space: the deal team and management see them, the client and guests don't. */
export function canViewRetros(role: Role): boolean {
  return can(role, "retros.view");
}
