import { createHash } from "crypto";
import { isIP } from "net";

// Rules of the sign-in limit. Pure (no DB): tested in login-limit-core.test.ts;
// the counters are in lib/login-limit.ts.

export type LoginLimit = {
  /** Wrong passwords allowed before sign-in pauses. */
  allowed: number;
  /** The count starts again this long after the first one, or after a pause ends. */
  windowSeconds: number;
};

/** First pause, doubled on every further wrong password up to the longest. */
export const FIRST_PAUSE_SECONDS = 60;
export const LONGEST_PAUSE_SECONDS = 15 * 60;

export const ACCOUNT_LIMIT: LoginLimit = { allowed: 5, windowSeconds: 60 * 60 };
// Much higher: a whole office can share one address.
export const ADDRESS_LIMIT: LoginLimit = { allowed: 50, windowSeconds: 15 * 60 };

/** Hashed, so the row has a fixed size and never stores a password typed into the email box. */
export function accountKey(email: string): string {
  return "account:" + createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

/** How many proxies in front of the app add to X-Forwarded-For (TRUSTED_PROXY_HOPS, default 1; 0 = none). */
export function trustedProxyHops(value: string | undefined): number {
  if (value === undefined || value.trim() === "") return 1;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : 1;
}

/**
 * The client's address as our own proxy saw it: the last X-Forwarded-For entry
 * (further left with more proxies). Entries before that come from the client
 * and can be made up. Null when it doesn't identify one client: loopback and
 * private addresses are usually the proxy or Docker itself, and limiting those
 * would pause sign-in for everyone.
 */
export function clientAddress(forwardedFor: unknown, hops: number): string | null {
  if (hops < 1 || typeof forwardedFor !== "string") return null;
  const raw = forwardedFor.split(",").at(-hops)?.trim() ?? "";
  const ip = raw.replace(/^\[(.*)\](:\d+)?$/, "$1").replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1").replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIP(ip) === 4) return /^(0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? null : ip;
  if (isIP(ip) !== 6 || ip.includes("%")) return null;
  // One IPv6 customer gets a whole /64, so count per /64.
  const [head, tail] = new URL(`http://[${ip}]/`).hostname.slice(1, -1).split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  if (/^(f[cd]|fe[89ab])/.test(groups[0].padStart(4, "0")) || groups.slice(0, 7).every((g) => g === "0")) return null;
  return groups.slice(0, 4).join(":") + "::/64";
}

export function addressKey(address: string): string {
  return `ip:${address}`;
}
