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
