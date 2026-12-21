import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { UserError } from "@/lib/user-error";

// Integration secrets (Phase 4). The Jira API token is stored encrypted
// (AES-256-GCM) because the portal has to send it back to Jira; tokens that
// outside systems present to the portal (the pipeline's bearer token, Jira's
// webhook link) are stored only as a SHA-256 hash and shown once.
//
// The key is INTEGRATION_SECRET_KEY, or derived from NEXTAUTH_SECRET when
// that isn't set. Changing it makes saved Jira tokens unreadable: the
// integration page then asks for the token again.

function key(): Buffer {
  const explicit = process.env.INTEGRATION_SECRET_KEY;
  const base = explicit || (process.env.NEXTAUTH_SECRET ? `pm-portal-integrations:${process.env.NEXTAUTH_SECRET}` : "");
  if (!base) throw new UserError("Set INTEGRATION_SECRET_KEY (or NEXTAUTH_SECRET) before saving integration tokens.");
  return createHash("sha256").update(base).digest();
}

export function encryptSecret(plain: string, k: Buffer = key()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
}

/** The plain secret, or null when it can't be read (wrong key, damaged value). */
export function decryptSecret(stored: string | null | undefined, k?: Buffer): string | null {
  if (!stored || !stored.startsWith("v1:")) return null;
  try {
    const raw = Buffer.from(stored.slice(3), "base64");
    const decipher = createDecipheriv("aes-256-gcm", k ?? key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** A new random token for an outside system to present, with the hash to store. */
export function newToken(prefix: string): { token: string; hash: string } {
  const token = `${prefix}_${randomBytes(24).toString("base64url")}`;
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token.trim()).digest("hex");
}
