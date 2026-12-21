// Messages from server actions that people should read.
//
// In production Next.js hides the text of an error thrown in a server action:
// the browser gets "Minified React error #441" and a digest. It keeps a digest
// the error already has, so UserError carries its message there. Every other
// error stays hidden, since it can name tables, files or settings.
//
// Server: throw new UserError("…"). Browser: errorText(err, "Couldn't save.").
// lib/user-error.test.ts fails when either side goes back to plain errors.

const PREFIX = "user-message:";

/** An error whose message is written for the person using the portal. Never put secrets or raw technical errors in it. */
export class UserError extends Error {
  readonly digest: string;
  constructor(message: string) {
    super(message);
    this.name = "UserError";
    this.digest = PREFIX + message;
  }
}

const digestOf = (err: unknown): string => {
  const digest = typeof err === "object" && err !== null ? (err as { digest?: unknown }).digest : undefined;
  return typeof digest === "string" ? digest : "";
};

/** The message of a UserError, on the server or after it reached the browser; null for any other error. */
export function userMessage(err: unknown): string | null {
  const digest = digestOf(err);
  return digest.startsWith(PREFIX) ? digest.slice(PREFIX.length) : null;
}

/** An error thrown on the server, as the browser sees it. */
export const isServerError = (err: unknown): boolean => digestOf(err) !== "";

/** Not a failure: how redirect() in a server action reaches the browser. Next.js has to get it. */
export const isRedirectSignal = (err: unknown): boolean => digestOf(err).startsWith("NEXT_REDIRECT");

/** What to tell the person when something they did failed. `fallback` says what failed: "Couldn't save the link." */
export function errorText(err: unknown, fallback = "Something went wrong."): string {
  const message = userMessage(err);
  if (message !== null) return message;
  if (!(err instanceof Error)) return fallback;
  // The page was open while a new version went live: its actions no longer exist.
  if (err.name === "UnrecognizedActionError" || /Server Action .* was not found|Failed to find Server Action/i.test(err.message)) {
    return "The portal was updated while this page was open. Reload the page and try again.";
  }
  // Chrome, Safari and Firefox each word a lost connection differently.
  if (err instanceof TypeError && /failed to fetch|load failed|networkerror/i.test(err.message)) {
    return "Couldn't reach the portal. Check your connection and try again.";
  }
  // proxy.ts answers an action from an ended session with the login page, which isn't an action's answer.
  if (/unexpected response was received from the server/i.test(err.message)) return `${fallback} You may have been signed out. Reload the page and try again.`;
  const digest = digestOf(err);
  // requireUser() sends someone whose session ended to the login page.
  if (/^NEXT_REDIRECT;[^;]*;\/login/.test(digest)) return "You've been signed out. Sign in again to continue.";
  if (digest.startsWith("NEXT_HTTP_ERROR_FALLBACK")) return "That no longer exists, or you don't have access to it. Reload the page.";
  const hidden = digest || /^Minified React error/.test(err.message);
  // The reference is next to the full error in the server's log.
  if (hidden) return `${fallback} Reload the page and try again.${digest ? ` (Reference ${digest})` : ""}`;
  return err.message || fallback;
}
