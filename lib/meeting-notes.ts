// Meeting notes import (Phase 3): lines in pasted minutes that start with
// Action:, Decision: or Risk: become draft items, with @name read as the owner
// and "by <date>" as the due date. Pure (no DB) — tested in
// meeting-notes.test.ts. The PM reviews and edits the drafts before saving
// (app/projects/[projectId]/decisions/meeting-notes-actions.ts).

export type DraftKind = "action" | "decision" | "risk";

export type MeetingDraft = {
  line: number;
  kind: DraftKind;
  text: string;
  ownerPersonId: string | null;
  /** The @name as typed, when it didn't match exactly one person. */
  unmatchedOwner: string | null;
  dueDate: string | null; // yyyy-mm-dd
};

const PREFIX: Record<string, DraftKind> = {
  action: "action",
  "action item": "action",
  ai: "action",
  todo: "action",
  "to do": "action",
  decision: "decision",
  decided: "decision",
  agreed: "decision",
  risk: "risk",
  issue: "risk",
};

const LINE = /^\s*(?:[-*•·]|\d+[.)])?\s*(action item|action|ai|todo|to do|decision|decided|agreed|risk|issue)\s*[:\-–]\s*(.+)$/i;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function validYmd(y: number, m: number, d: number): Date | null {
  const dt = new Date(y, m, d);
  return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d ? dt : null;
}

/** A day/month without a year is the next one on or after the meeting. */
function withYear(m: number, d: number, meeting: Date): Date | null {
  const same = validYmd(meeting.getFullYear(), m, d);
  if (same && same >= addDays(meeting, 0)) return same;
  return validYmd(meeting.getFullYear() + 1, m, d);
}

/**
 * The date in "by …", relative to the meeting: 2026-12-15, 15/12, 15/12/2026,
 * 15 Dec, Dec 15, Friday (the next one), today, tomorrow, next week, EOW
 * (end of the working week: Thursday in Bangladesh), EOM.
 */
export function parseDueDate(raw: string, meeting: Date): Date | null {
  const s = raw.trim().toLowerCase().replace(/[.,;]+$/, "");
  const base = new Date(meeting.getFullYear(), meeting.getMonth(), meeting.getDate());
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return validYmd(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?$/.exec(s);
  if (m) return m[3] ? validYmd(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]) : withYear(+m[2] - 1, +m[1], base);
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})(?:\s+(\d{4}))?$/.exec(s);
  if (m && MONTHS.includes(m[2].slice(0, 3))) return m[3] ? validYmd(+m[3], MONTHS.indexOf(m[2].slice(0, 3)), +m[1]) : withYear(MONTHS.indexOf(m[2].slice(0, 3)), +m[1], base);
  m = /^([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/.exec(s);
  if (m && MONTHS.includes(m[1].slice(0, 3))) return m[3] ? validYmd(+m[3], MONTHS.indexOf(m[1].slice(0, 3)), +m[2]) : withYear(MONTHS.indexOf(m[1].slice(0, 3)), +m[2], base);
  if (s === "today" || s === "eod") return base;
  if (s === "tomorrow") return addDays(base, 1);
  if (s === "next week") return addDays(base, 7);
  if (s === "eow" || s === "end of week" || s === "end of the week") return addDays(base, (4 - base.getDay() + 7) % 7);
  if (s === "eom" || s === "end of month" || s === "end of the month") return new Date(base.getFullYear(), base.getMonth() + 1, 0);
  const wd = WEEKDAYS.findIndex((w) => s === w || s === `next ${w}` || s === w.slice(0, 3));
  if (wd >= 0) {
    const diff = (wd - base.getDay() + 7) % 7 || 7;
    return addDays(base, s.startsWith("next ") && diff < 7 ? diff + 7 : diff);
  }
  return null;
}

const BY = /\s*\b(?:by|due|before)\s*:?\s+((?:next\s+)?[a-z]+(?:\s+(?:of\s+)?(?:the\s+)?week|\s+month)?|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?|\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}(?:\s+\d{4})?|[a-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)\s*([.,;]?)\s*$/i;
const MENTION = /@(?:"([^"]+)"|([A-Za-z][\w.'-]*(?:_[\w.'-]+)*))/;

/** The one person whose name (full, without spaces, or first name) is `raw`; null if none or several. */
export function matchPerson(raw: string, people: { id: string; name: string }[]): string | null {
  const want = raw.replace(/_/g, " ").trim().toLowerCase();
  const exact = people.filter((p) => p.name.trim().toLowerCase() === want);
  if (exact.length === 1) return exact[0].id;
  const squashed = people.filter((p) => p.name.toLowerCase().replace(/\s+/g, "") === want.replace(/\s+/g, ""));
  if (squashed.length === 1) return squashed[0].id;
  const first = people.filter((p) => p.name.trim().toLowerCase().split(/\s+/)[0] === want);
  return first.length === 1 ? first[0].id : null;
}

/** Reads the minutes; returns the drafts and how many lines weren't items. */
export function parseMeetingNotes(text: string, meeting: Date, people: { id: string; name: string }[]): { drafts: MeetingDraft[]; ignoredLines: number } {
  const drafts: MeetingDraft[] = [];
  let ignoredLines = 0;
  text.replace(/\r\n?/g, "\n").split("\n").forEach((rawLine, i) => {
    if (!rawLine.trim()) return;
    const m = LINE.exec(rawLine);
    if (!m) {
      ignoredLines++;
      return;
    }
    const kind = PREFIX[m[1].toLowerCase()];
    let body = m[2].trim();

    let dueDate: string | null = null;
    const by = BY.exec(body);
    if (by) {
      const d = parseDueDate(by[1], meeting);
      if (d) {
        dueDate = ymd(d);
        body = body.slice(0, by.index).trim();
      }
    }

    let ownerPersonId: string | null = null;
    let unmatchedOwner: string | null = null;
    const at = MENTION.exec(body);
    if (at) {
      let name = (at[1] ?? at[2]).replace(/[.,;:]+$/, "");
      let length = at[0].length;
      // "@Mitu Das": take the next word too when the two make someone's full name.
      const next = at[2] ? /^\s+([A-Za-z][\w'-]*)/.exec(body.slice(at.index + length)) : null;
      if (next && people.some((p) => p.name.trim().toLowerCase() === `${name} ${next[1]}`.toLowerCase())) {
        name = `${name} ${next[1]}`;
        length += next[0].length;
      }
      ownerPersonId = matchPerson(name, people);
      if (!ownerPersonId) unmatchedOwner = name;
      body = (body.slice(0, at.index) + body.slice(at.index + length)).replace(/\s{2,}/g, " ").replace(/^[\s,:-]+|[\s,:-]+$/g, "");
    }

    if (body) drafts.push({ line: i + 1, kind, text: body, ownerPersonId, unmatchedOwner, dueDate: kind === "decision" ? null : dueDate });
  });
  return { drafts, ignoredLines };
}
