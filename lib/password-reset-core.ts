import { randomBytes } from "crypto";

/**
 * The password a new account or Reset password gives: the default from the
 * server setting DEFAULT_RESET_PASSWORD when it's set (kept out of the code,
 * and never sent to the browser), otherwise a random one shown once to the
 * admin. Either way the person must choose a new one at their next sign-in.
 */
export function resetPasswordFrom(configured: string | undefined): { password: string; isDefault: boolean } {
  const value = configured?.trim();
  if (value) return { password: value, isDefault: true };
  return { password: randomBytes(9).toString("base64url"), isDefault: false };
}

/** What's wrong with a new password, or null. The same 8-character rule as Settings → Password. */
export function newPasswordProblem(next: string, confirm: string): string | null {
  if (next.length < 8) return "The new password must be at least 8 characters.";
  if (next !== confirm) return "The two passwords don't match.";
  return null;
}
