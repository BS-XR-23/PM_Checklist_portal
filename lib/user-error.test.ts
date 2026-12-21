import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UserError, errorText, isRedirectSignal, isServerError, userMessage } from "./user-error";
import { sentryOptions } from "./error-tracking-core";

/** What the browser gets for an error thrown in a server action in production: no message, only the digest. */
const inBrowser = (digest: string) => Object.assign(new Error("Minified React error #441; visit https://react.dev/errors/441"), { digest });

describe("errorText", () => {
  it("shows a UserError's message after it crossed to the browser", () => {
    const e = new UserError('This sprint is closed — "Sprint 3" (বাংলা).');
    expect(errorText(inBrowser(e.digest), "Failed.")).toBe(e.message);
    expect(errorText(e)).toBe(e.message);
    expect(userMessage(inBrowser(e.digest))).toBe(e.message);
  });
  it("hides any other server error, and gives the reference to look up", () => {
    const text = errorText(inBrowser("2338391045"), "Couldn't save the link.");
    expect(text).toBe("Couldn't save the link. Reload the page and try again. (Reference 2338391045)");
    expect(userMessage(inBrowser("2338391045"))).toBeNull();
  });
  it("never shows React's code when there's no digest either", () => {
    expect(errorText(new Error("Minified React error #441; visit …"), "Failed.")).toBe("Failed. Reload the page and try again.");
    expect(errorText(new Error("An unexpected response was received from the server."), "Failed.")).toBe("Failed. You may have been signed out. Reload the page and try again.");
  });
  it("explains a lost connection, an updated portal, an ended session and a missing page", () => {
    for (const m of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) expect(errorText(new TypeError(m))).toMatch(/Check your connection/);
    expect(errorText(new Error('Server Action "40ab" was not found on the server. \nRead more: …'))).toMatch(/portal was updated/);
    expect(errorText(inBrowser("NEXT_REDIRECT;push;/login;307;"))).toMatch(/signed out/);
    expect(errorText(inBrowser("NEXT_HTTP_ERROR_FALLBACK;404"))).toMatch(/no longer exists/);
  });
  it("keeps messages made in the browser, and the fallback for things that aren't errors", () => {
    expect(errorText(new Error("The model didn't answer with JSON."))).toBe("The model didn't answer with JSON.");
    expect(errorText(new TypeError("x is not a function"))).toBe("x is not a function");
    for (const v of [undefined, null, "text", new Error("")]) expect(errorText(v, "Failed.")).toBe("Failed.");
  });
  it("tells redirects and server errors apart", () => {
    expect(isRedirectSignal(inBrowser("NEXT_REDIRECT;push;/projects/1;307;"))).toBe(true);
    expect(isRedirectSignal(new UserError("No."))).toBe(false);
    expect([isServerError(inBrowser("1")), isServerError(new Error("x")), isServerError(null)]).toEqual([true, false, false]);
  });
});

describe("error tracking", () => {
  it("leaves out messages meant for the person, and keeps real errors", () => {
    const { beforeSend } = sentryOptions();
    const event = { type: undefined, message: "m" } as const;
    expect(beforeSend(event, { originalException: new UserError("Give the role a name.") })).toBeNull();
    expect(beforeSend(event, { originalException: new Error("boom") })).toMatchObject({ message: "m" });
    expect(beforeSend(event)).toMatchObject({ message: "m" });
  });
});

describe("the code", () => {
  const files = ["app", "components"]
    .flatMap((dir) => (readdirSync(dir, { recursive: true }) as string[]).map((f) => `${dir}/${f}`))
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => ({ f, src: readFileSync(f, "utf8") }));
  const using = (kind: string) => files.filter(({ src }) => src.startsWith(`"use ${kind}"`));

  it("throws UserError in server actions: production hides the text of a plain Error", () => {
    const actions = using("server");
    expect(actions.length).toBeGreaterThan(40);
    expect(actions.filter(({ src }) => /throw new Error\(/.test(src)).map(({ f }) => f)).toEqual([]);
  });
  it("shows errors with errorText in the browser", () => {
    expect(using("client").filter(({ src }) => /instanceof Error \? \w+\.message/.test(src)).map(({ f }) => f)).toEqual([]);
  });
  it("calls actions with useActionTransition, so a failure doesn't replace the page", () => {
    const own = "components/ui/action-errors.tsx";
    expect(using("client").filter(({ f, src }) => f !== own && /\buseTransition\(/.test(src)).map(({ f }) => f)).toEqual([]);
  });
});
