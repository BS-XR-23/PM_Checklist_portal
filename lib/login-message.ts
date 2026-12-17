// The error a paused sign-in sends to the login page. Client-safe: the server
// throws it (lib/auth.ts), the page turns it into a sentence.

const PREFIX = "login-paused:";

export function loginPausedError(until: Date, now: Date = new Date()): Error {
  return new Error(PREFIX + Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000)));
}

export function loginErrorText(error: string): string {
  const seconds = error.startsWith(PREFIX) ? Number(error.slice(PREFIX.length)) : NaN;
  if (!Number.isFinite(seconds)) return "Incorrect email or password.";
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
