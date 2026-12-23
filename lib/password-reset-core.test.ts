import { describe, it, expect } from "vitest";
import { randomBytes } from "crypto";
import { newPasswordProblem, resetPasswordFrom } from "./password-reset-core";

describe("resetPasswordFrom", () => {
  it("uses the server's default when it's set, trimmed", () => {
    const configured = randomBytes(6).toString("hex");
    expect(resetPasswordFrom(configured)).toEqual({ password: configured, isDefault: true });
    expect(resetPasswordFrom(`  ${configured}\n`)).toEqual({ password: configured, isDefault: true });
  });

  it("makes a random 12-character one when the setting is missing or blank", () => {
    for (const configured of [undefined, "", "   "]) {
      const r = resetPasswordFrom(configured);
      expect(r.isDefault).toBe(false);
      expect(r.password).toHaveLength(12);
    }
    expect(resetPasswordFrom(undefined).password).not.toBe(resetPasswordFrom(undefined).password);
  });
});

describe("newPasswordProblem", () => {
  const pw = randomBytes(8).toString("hex");
  it("needs at least 8 characters, typed the same twice", () => {
    expect(newPasswordProblem("short", "short")).toMatch(/at least 8/);
    expect(newPasswordProblem(pw, `${pw}x`)).toMatch(/don't match/);
    expect(newPasswordProblem(pw, pw)).toBeNull();
  });
});
