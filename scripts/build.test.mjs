import { describe, expect, it } from "vitest";
import { migrationDecision, workerDecision } from "./build.mjs";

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

describe("workerDecision", () => {
  const server = { env: {}, platform: "linux", branch: "main", hasPm2: true };

  it("starts or restarts the worker on a server build of main with pm2", () => {
    expect(workerDecision(server)).toEqual({ start: true, reason: "server build of main" });
  });

  it("skips CI, other branches, a developer's machine and no pm2", () => {
    expect(workerDecision({ ...server, env: { CI: "true" } }).start).toBe(false);
    expect(workerDecision({ ...server, env: { CI: "true", JOBS_WORKER_ON_BUILD: "1" } }).start).toBe(false);
    expect(workerDecision({ ...server, branch: "feat/x" }).start).toBe(false);
    expect(workerDecision({ ...server, branch: null }).start).toBe(false);
    expect(workerDecision({ ...server, platform: "darwin" }).start).toBe(false);
    expect(workerDecision({ ...server, hasPm2: false }).reason).toMatch(/pm2 isn't installed/);
  });

  it("can be turned off, or allowed on macOS/Windows", () => {
    expect(workerDecision({ ...server, env: { JOBS_WORKER_ON_BUILD: "0" } }).start).toBe(false);
    expect(workerDecision({ ...server, platform: "darwin", env: { JOBS_WORKER_ON_BUILD: "1" } }).start).toBe(true);
  });
});
