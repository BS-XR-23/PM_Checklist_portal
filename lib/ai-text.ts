// Shared checks for text the in-browser model writes (plan section 8): split
// it into sentences with the markdown taken out, and tell whether each
// number in a sentence came from the facts the model was given. Used by
// lib/uat-note-ai.ts and lib/sprint-cpi-ai.ts. Pure and browser-safe —
// tested in ai-text.test.ts.

/** A number on its own: not part of a code or name like "D2", "U3", "3G" or "OAuth2". */
const NUMBER = /(?<![A-Za-z\d.])\d+(?:[.,]\d+)?(?![A-Za-z\d])/g;

export const numbersIn = (s: string): number[] => (s.match(NUMBER) ?? []).map((n) => Number(n.replace(",", "")));

/**
 * Whether a number in the model's text is one of the facts': the same value
 * give or take rounding (66.7 written as 67, 0.634 as 0.63), or a ratio
 * written as a percentage (0.63 as 63%).
 */
export function factNumbers(factsText: string): (n: number) => boolean {
  const known = numbersIn(factsText);
  return (n) =>
    known.some((a) => {
      const tolerance = Number.isInteger(a) && Number.isInteger(n) ? 0 : a < 10 ? 0.01 : 0.5;
      return Math.abs(a - n) <= tolerance || (a < 10 && !Number.isInteger(a) && Math.abs(a * 100 - n) <= 0.5);
    });
}

/**
 * The model's text as sentences: heading lines dropped, bold, code marks,
 * bullets and numbering removed, lines joined, then split at . ! ? followed
 * by a space (so "Release 2.0" and "0.85" stay whole), with `label`
 * stripped from the start of each.
 */
export function toSentences(text: string, label?: RegExp): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !/^\s*#{1,6}\s/.test(line))
    .map((line) =>
      line
        .replace(/\*\*|__|`/g, "")
        .replace(/^\s*(?:(?:[-*•]|\d+[.)])\s+)+/, "")
        .trim()
    )
    .filter(Boolean)
    .join(" ")
    .split(/(?<=[.!?]["')\]]?)\s+/)
    .map((s) => (label ? s.trim().replace(label, "") : s).trim())
    .filter(Boolean);
}

/** For dropping repeated sentences: lower case, punctuation folded to spaces. */
export const sentenceKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Word matching for picking what's relevant before the model reads it
// (lib/cr-impact-ai.ts, lib/checklist-explain-ai.ts).
const STOP = new Set(
  "the and for with from that this into will should must can are was were has have had not but all any our your their its add adds added new make makes use used using also more when then than able need needs each per via user users across whole even later same back another like other others get gets they them out one two three after before".split(
    " "
  )
);
/** Lower-case words of three letters or more, without common filler. */
export const keywords = (s: string): string[] => (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 3 && !STOP.has(w));
/** A word without its ending: "payment" → "pay", "answers" → "answer", "progression" → "progress". */
const stem = (w: string) => w.replace(/(?:ments?|ings?|ions?|ers?|ed|es|s)$/, (end) => (w.length - end.length >= 3 ? "" : end));
/** The same word, or one stem starts the other with at least four letters ("chat" and "chatbot"; "dev" isn't "device"). */
export const sameWord = (a: string, b: string) => {
  const x = stem(a);
  const y = stem(b);
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
};
/** Whether two word lists share a word (in any of its forms). */
export const shares = (a: string[], b: string[]) => a.some((x) => b.some((y) => sameWord(x, y)));
