import { z } from "zod";
import { matchPerson, parseDueDate, ymd, type DraftKind, type MeetingDraft } from "@/lib/meeting-notes";

// "Read with AI" for the meeting notes import (plan section 8, item 7):
// free-form minutes, with no Action:/Decision:/Risk: prefixes, read by the
// in-browser model. The model only lists the items and copies, word for
// word, each one's owner, due date and a quote from the notes. Code does the
// rest with the same helpers as the prefix reader (lib/meeting-notes.ts):
// the owner is matched to People, the due date worked out from the meeting
// date, and an item whose quote isn't in the notes is flagged and
// unticked; an owner or date the notes don't mention is dropped. The PM
// reviews every row before saving. Pure and browser-safe — tested in
// meeting-notes-ai.test.ts.

/** Notes sent per model call: ~700 tokens, leaving room for the prompt and a long list back in a 4k context. */
export const MAX_CHUNK_CHARS = 2800;
export const MAX_NOTES_CHARS = 30000;

export const MEETING_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["action", "decision", "risk"] },
          text: { type: "string" },
          owner: { type: "string" },
          due: { type: "string" },
          quote: { type: "string" },
        },
        required: ["kind", "text", "owner", "due", "quote"],
      },
    },
  },
  required: ["items"],
} as const;

export const MEETING_PROMPT = [
  "You read meeting notes and list what came out of the meeting. Reply with JSON only, in this shape:",
  '{"items":[{"kind":"action","text":"...","owner":"...","due":"...","quote":"..."}]}',
  "Kinds:",
  "- action: something a person or team has to do after the meeting.",
  "- decision: something the meeting agreed or decided.",
  "- risk: something that could go wrong or delay the project.",
  "Rules:",
  "- text: the item in one short line, starting with a verb for an action (\"Send the UAT build to the client\").",
  "- owner: who has to do it, copied exactly as the notes write the name; \"\" if the notes don't say.",
  "- due: when, copied exactly as the notes write it (\"Friday\", \"15 Dec\", \"next week\"); \"\" if the notes don't say.",
  "- quote: the words from the notes the item comes from, copied exactly.",
  "- List every action, decision and risk in the notes, in the order they appear. Notes often have many.",
  "- Only what the notes say. Leave out greetings, attendance and general discussion. Don't invent owners or dates.",
  "Example notes:",
  "Zara to send the signed contract to the client by Friday. We agreed to use the vendor's mock API until their sandbox is ready. Photos from the client may arrive late, which could push the gallery back. Karim will book the demo room.",
  "Example answer:",
  '{"items":[{"kind":"action","text":"Send the signed contract to the client","owner":"Zara","due":"Friday","quote":"Zara to send the signed contract to the client by Friday"},{"kind":"decision","text":"Use the vendor\'s mock API until their sandbox is ready","owner":"","due":"","quote":"We agreed to use the vendor\'s mock API until their sandbox is ready"},{"kind":"risk","text":"Client photos may arrive late and push the gallery back","owner":"","due":"","quote":"Photos from the client may arrive late, which could push the gallery back"},{"kind":"action","text":"Book the demo room","owner":"Karim","due":"","quote":"Karim will book the demo room"}]}',
].join("\n");

/**
 * The notes in pieces of at most `max` characters, split at blank lines,
 * then lines, then sentences, so no item is cut in half.
 */
export function chunkNotes(text: string, max = MAX_CHUNK_CHARS): string[] {
  const pieces = text
    .replace(/\r\n?/g, "\n")
    .slice(0, MAX_NOTES_CHARS)
    .split(/\n\s*\n/)
    .flatMap((para) => (para.length <= max ? [para] : para.split("\n")))
    .flatMap((line) => (line.length <= max ? [line] : line.split(/(?<=[.!?])\s+/)))
    .flatMap((s) => (s.length <= max ? [s] : s.match(new RegExp(`[\\s\\S]{1,${max}}`, "g")) ?? []))
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const p of pieces) {
    if (current && current.length + p.length + 2 > max) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${p}` : p;
  }
  if (current) chunks.push(current);
  return chunks;
}

export function meetingMessages(chunk: string): { role: "system" | "user"; content: string }[] {
  return [
    { role: "system", content: MEETING_PROMPT },
    { role: "user", content: `Notes:\n${chunk}` },
  ];
}

const answerSchema = z.object({
  items: z.array(
    z.object({
      kind: z.string().optional().nullable(),
      text: z.string().optional().nullable(),
      owner: z.string().optional().nullable(),
      due: z.string().optional().nullable(),
      quote: z.string().optional().nullable(),
    })
  ),
});

export type AiMeetingDraft = MeetingDraft & {
  /** Why the PM should look harder at this row (shown on the review table). */
  flags: string[];
  /** The quote was found in the notes; rows without it start unticked. */
  grounded: boolean;
  /** The model's quote from the notes (used to find lines no item covers). */
  quote: string;
};

export const FLAG_NOT_IN_NOTES = "Not found in the notes: check it";
export const FLAG_DUE_NOT_READ = "Due date not understood";

const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const tidy = (s: string | null | undefined, max: number) =>
  (s ?? "")
    .replace(/\s+/g, " ")
    .replace(/^["'“”\s]+|["'“”\s]+$/g, "")
    .trim()
    .slice(0, max);

/** Most of the quote's words (at least 70%) appear in the notes, in any order. */
function quoteInNotes(quote: string, notesWords: Set<string>): boolean {
  const w = words(quote);
  if (w.length === 0) return false;
  return w.filter((x) => notesWords.has(x)).length / w.length >= 0.7;
}

const FILLER = new Set("about after before from have into that than their them then they this until what when will with".split(" "));
/**
 * At least half of the item's own longer words appear in the notes. A quote
 * can be real while the line written from it isn't (a small model sometimes
 * repeats its prompt's example).
 */
function textInNotes(text: string, notesWords: Set<string>): boolean {
  const w = words(text).filter((x) => x.length >= 4 && !FILLER.has(x));
  return w.length === 0 || w.filter((x) => notesWords.has(x)).length / w.length >= 0.5;
}

/** Owners that aren't a person: dropped, the PM picks one. */
const NOT_A_PERSON = new Set(["team", "the team", "we", "us", "all", "everyone", "everybody", "nobody", "client", "the client", "they", "tbd", "n/a", "none", "meeting", "attendees", "vendor", "pm", "po", "qa", "dev", "devs"]);
/** One to three words, none starting lower case ("Omar", "Rafi Ahmed"; not "client's IT team"). */
const NAME_SHAPE = /^[^\sa-z0-9][^\s0-9]*(?: [^\sa-z0-9][^\s0-9]*){0,2}$/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The model's items for one chunk, checked against that chunk: kind
 * normalised (an unknown one is dropped), owner kept only if the notes name
 * it and matched to People, due date kept only if the notes say it and
 * worked out from the meeting date (actions only), and the item
 * flagged and unticked when its quote or its wording isn't in the notes
 * (dropped when neither is: an echo of the prompt's example). Throws if the
 * answer isn't the expected JSON (the page retries once).
 */
export function parseMeetingAnswer(answer: string, chunk: string, meeting: Date, people: { id: string; name: string }[]): AiMeetingDraft[] {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model didn't answer with JSON.");
  const { items } = answerSchema.parse(JSON.parse(answer.slice(start, end + 1)));
  const notesWords = new Set(words(chunk));
  const lowerNotes = chunk.toLowerCase();
  const out: AiMeetingDraft[] = [];
  for (const it of items) {
    let kind = (it.kind ?? "").trim().toLowerCase() as DraftKind;
    if (kind !== "action" && kind !== "decision" && kind !== "risk") continue;
    let text = tidy(it.text, 300)
      .replace(/[.;]+$/, "")
      .replace(/^(?:possible\s+)?(?:risk|decision|action(?:\s+item)?)\s*:\s*/i, "");
    if (!text) continue;
    const quote = tidy(it.quote, 500);
    const quoteOk = quoteInNotes(quote || text, notesWords);
    const textOk = textInNotes(text, notesWords);
    if (!quoteOk && !textOk) continue;
    const grounded = quoteOk && textOk;
    const flags = grounded ? [] : [FLAG_NOT_IN_NOTES];

    // Owner: only a name the notes use (every word of it), then matched to
    // People; one that matches nobody is shown to the PM only if it looks
    // like a name.
    const ownerRaw = tidy(it.owner, 80).replace(/^@/, "");
    const named = ownerRaw && !NOT_A_PERSON.has(ownerRaw.toLowerCase()) && words(ownerRaw).length > 0 && words(ownerRaw).every((w) => notesWords.has(w)) ? ownerRaw : "";
    const ownerPersonId = named ? matchPerson(named, people) : null;
    const unmatchedOwner = named && !ownerPersonId && NAME_SHAPE.test(named) ? named : null;

    // "Sadia to send…", "Nadia will load…": someone has a job, so an action, whatever the model called it.
    if (kind === "decision" && named && new RegExp(`\\b${escapeRe(named)}\\s+(?:to|will|must|should|needs? to|has to)\\b`, "i").test(quote || text)) kind = "action";

    // "Nadia will load the questions" → "Load the questions": the owner has its own column.
    if (kind === "action" && named) {
      const bare = text.replace(new RegExp(`^${escapeRe(named)}\\s+(?:will|to|must|should|needs? to|has to)\\s+`, "i"), "");
      if (bare && bare !== text) text = bare.charAt(0).toUpperCase() + bare.slice(1);
    }

    // Due: only a phrase the notes use, worked out from the meeting date. Only actions have one.
    let dueDate: string | null = null;
    const dueRaw = tidy(it.due, 60).replace(/^(?:by|before|due|on)\s+/i, "");
    if (kind === "action" && dueRaw && lowerNotes.includes(dueRaw.toLowerCase())) {
      const d = parseDueDate(dueRaw, meeting);
      if (d) dueDate = ymd(d);
      else flags.push(`${FLAG_DUE_NOT_READ}: "${dueRaw}"`);
    }

    out.push({ line: 0, kind, text, ownerPersonId, unmatchedOwner, dueDate, flags, grounded, quote });
  }
  return out;
}

/** Words that mark a line as an action, decision or risk. */
const ITEM_CUE = /\b(?:to|will|must|should|needs?|agreed|decided|decision|risks?|could|may|might|block(?:s|ed)?|delays?|slips?|asap|by|before|deadline|owner)\b/i;

/**
 * Lines of the chunk that read like an item but that no item quotes, for a
 * second, shorter look (a small model often stops after the first few).
 * Split by line, then sentence; a piece counts as covered when an item's
 * quote has most (60%) of its words. Empty when nothing is left.
 */
export function uncoveredText(chunk: string, drafts: AiMeetingDraft[]): string {
  const quotes = drafts.map((d) => new Set(words(`${d.quote} ${d.text}`)));
  return chunk
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((p) => p.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter((p) => {
      const w = words(p);
      if (w.length < 4 || !ITEM_CUE.test(p)) return false;
      return !quotes.some((q) => w.filter((x) => q.has(x)).length / w.length >= 0.6);
    })
    .join("\n");
}

/**
 * Every chunk's items in one list: repeats (same text, whatever the kind) dropped,
 * and each row's `line` set to where its text starts in the notes, so
 * the review table follows the notes' order.
 */
export function mergeMeetingDrafts(perChunk: AiMeetingDraft[][], notes: string): AiMeetingDraft[] {
  const seen = new Set<string>();
  const lines = notes.replace(/\r\n?/g, "\n").split("\n").map((l) => new Set(words(l)));
  const lineOf = (text: string) => {
    const w = words(text);
    let best = 0;
    let score = 0;
    lines.forEach((l, i) => {
      const s = w.filter((x) => l.has(x)).length;
      if (s > score) {
        score = s;
        best = i + 1;
      }
    });
    return best;
  };
  return perChunk
    .flat()
    .filter((d) => {
      const key = words(d.text).join(" ");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((d) => ({ ...d, line: lineOf(d.text) }))
    .sort((a, b) => a.line - b.line);
}
