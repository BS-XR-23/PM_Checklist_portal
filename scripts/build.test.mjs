import { describe, expect, it } from "vitest";
import { migrationDecision } from "./build.mjs";

const server = { env: {}, platform: "linux", branch: "main", hasDatabase: true };

describe("migrationDecision", () => {
  it("migrates a server build of main", () => {
    expect(migrationDecision(server).migrate).toBe(true);
  });

  it("never migrates in CI, even when forced", () => {
    expect(migrationDecision({ ...server, env: { CI: "true" } }).migrate).toBe(false);
    expect(migrationDecision({ ...server, env: { CI: "true", MIGRATE_ON_BUILD: "1" } }).migrate).toBe(false);
  });

  it("skips without a database (the Docker image build)", () => {
    expect(migrationDecision({ ...server, hasDatabase: false, branch: null }).migrate).toBe(false);
  });

  it("skips other branches and a detached checkout", () => {
    expect(migrationDecision({ ...server, branch: "feature/x" }).migrate).toBe(false);
    expect(migrationDecision({ ...server, branch: null }).migrate).toBe(false);
    expect(migrationDecision({ ...server, branch: "feature/x", env: { MIGRATE_ON_BUILD: "1" } }).migrate).toBe(false);
  });

  it("skips a developer's Mac unless forced", () => {
    expect(migrationDecision({ ...server, platform: "darwin" }).migrate).toBe(false);
    expect(migrationDecision({ ...server, platform: "win32" }).migrate).toBe(false);
    expect(migrationDecision({ ...server, platform: "darwin", env: { MIGRATE_ON_BUILD: "1" } }).migrate).toBe(true);
  });

  it("MIGRATE_ON_BUILD=0 turns it off on the server", () => {
    expect(migrationDecision({ ...server, env: { MIGRATE_ON_BUILD: "0" } }).migrate).toBe(false);
  });
});
