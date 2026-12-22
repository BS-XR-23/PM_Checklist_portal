// Client record rules (roadmap P1.1): how a typed client name finds its
// record, which records look like the same company, and what a contact
// needs. Pure (no DB); tested in client-core.test.ts. The DB side is
// lib/clients.ts.

import { UserError } from "@/lib/user-error";

/** The name as stored: trimmed, inner runs of spaces collapsed. */
export function cleanClientName(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim();
}

/**
 * The unique key: two names with the same key are the same client
 * ("Acme Ltd" and " acme  ltd "). Must match the migration's backfill
 * (lower(btrim(regexp_replace(client, '\s+', ' ', 'g')))).
 */
export function clientNameKey(raw: string | null | undefined): string {
  return cleanClientName(raw).toLowerCase();
}

export const CLIENT_NAME_MAX = 200;

/** Checks a name for a new or renamed client; returns the cleaned name. Throws a message for the person. */
export function validateClientName(raw: string): string {
  const name = cleanClientName(raw);
  if (!name) throw new UserError("Enter the client's name.");
  if (name.length > CLIENT_NAME_MAX) throw new UserError(`Keep the client's name under ${CLIENT_NAME_MAX} characters.`);
  return name;
}

// Words that don't tell two companies apart: "Acme", "ACME Ltd." and
// "Acme Limited (BD)" are probably one client.
const NOISE = new Set([
  "the", "ltd", "limited", "inc", "incorporated", "llc", "plc", "co", "corp", "corporation", "company",
  "pvt", "private", "pte", "gmbh", "ag", "sa", "bv", "group", "bd", "bangladesh", "and",
]);

/** A loose key for spotting likely duplicates; never used to link records by itself. */
export function looseClientKey(raw: string): string {
  const words = cleanClientName(raw)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !NOISE.has(w));
  return words.join(" ");
}

/** Groups of two or more clients whose loose keys match, largest first: the merge screen's suggestions. */
export function likelyDuplicates<T extends { id: string; name: string }>(clients: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const c of clients) {
    const key = looseClientKey(c.name);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return Array.from(groups.values())
    .filter((g) => g.length > 1)
    .sort((a, b) => b.length - a.length || a[0].name.localeCompare(b[0].name));
}

// ---------------------------------------------------------------------------
// "Is this an existing client?" while a name is typed
// ---------------------------------------------------------------------------

/** Edit distance, capped: stops counting once it passes `max`. */
function distanceWithin(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  // Edits, with two swapped neighbouring letters ("Musuem") counting as one.
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], before[j - 2] + 1);
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    before = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** "intl" for "international", "dept" for "department": same first letter, the rest in order. */
function isShortForm(short: string, long: string): boolean {
  if (short.length < 3 || short.length >= long.length || short[0] !== long[0]) return false;
  let i = 0;
  for (const ch of long) if (ch === short[i]) i++;
  return i === short.length;
}

/** Two words that probably mean the same: equal, one starts the other, a short form, or a one-letter slip. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 3 && l.startsWith(s)) return true;
  if (isShortForm(s, l)) return true;
  return s.length >= 4 && distanceWithin(s, l, 1) <= 1;
}

/**
 * How much a typed name looks like an existing client, 0 (not at all) to 3:
 * 3 the same apart from Ltd, punctuation and case ("ACME Ltd." / "Acme");
 * 2 a typo or short form of every word ("Akij Ceramic" / "Akij Ceramics",
 * "Glenrich Intl School" / "Glenrich International School") or initials
 * ("DED" / "Dubai Economic Department");
 * 1 all of one name's words in the other ("Akij" / "Akij Ceramics").
 */
export function clientSimilarity(typed: string, existing: string): number {
  const a = looseClientKey(typed);
  const b = looseClientKey(existing);
  if (!a || !b) return 0;
  if (a === b) return 3;
  const wa = a.split(" ");
  const wb = b.split(" ");
  const [short, long] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  // Initials: one short word against the first letters of a longer name.
  if (short.length === 1 && long.length >= 2 && short[0].length >= 2 && short[0] === long.map((w) => w[0]).join("")) return 2;
  // Every word of the shorter name matched by a different word of the longer one.
  const used = new Set<number>();
  for (const w of short) {
    const i = long.findIndex((x, k) => !used.has(k) && sameWord(w, x));
    if (i < 0) return 0;
    used.add(i);
  }
  // A single short word inside a longer name only counts when it's distinctive enough.
  if (short.length === 1 && long.length > 1 && short[0].length < 3) return 0;
  if (short.length === long.length) return 2;
  return 1;
}

/** The existing clients a typed name looks like, closest first (at most `max`); never the exact same name. */
export function similarClientNames(typed: string, names: string[], max = 3): string[] {
  const key = clientNameKey(typed);
  if (!key) return [];
  return names
    .filter((n) => clientNameKey(n) !== key)
    .map((n) => ({ n, score: clientSimilarity(typed, n) }))
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score || x.n.localeCompare(y.n))
    .slice(0, max)
    .map((x) => x.n);
}

export type ContactInput = { name: string; role: string; email: string; phone: string };

/** Checks a client contact; returns the cleaned values (empty ones as null). Throws a message for the person. */
export function validateContact(input: ContactInput): { name: string; role: string | null; email: string | null; phone: string | null } {
  const name = cleanClientName(input.name);
  if (!name) throw new UserError("Enter the contact's name.");
  const email = input.email.trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("That email address doesn't look right.");
  const phone = cleanClientName(input.phone);
  if (phone && !/^[+\d][\d\s()./-]{4,}$/.test(phone)) throw new UserError("Use digits, spaces and + ( ) - for the phone number.");
  const role = cleanClientName(input.role);
  for (const [label, v, max] of [["name", name, 120], ["role", role, 120], ["email", email, 200], ["phone", phone, 40]] as const) {
    if (v.length > max) throw new UserError(`Keep the contact's ${label} under ${max} characters.`);
  }
  return { name, role: role || null, email: email || null, phone: phone || null };
}

/** The notes kept after merging: the target's, then each merged client's under its name. */
export function mergedNotes(target: { notes: string | null }, sources: { name: string; notes: string | null }[]): string | null {
  const parts = [target.notes?.trim() || null, ...sources.filter((s) => s.notes?.trim()).map((s) => `From ${s.name}:\n${s.notes!.trim()}`)].filter(Boolean);
  return parts.length ? parts.join("\n\n") : null;
}
