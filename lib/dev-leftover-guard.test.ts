import { describe, it, expect } from "vitest";
import { launchersOf, type ProcessInfo } from "./dev-leftover-guard";

const from = (table: Record<number, ProcessInfo>) => launchersOf(30, (pid) => table[pid] ?? null);
const next: ProcessInfo = { ppid: 20, command: "node /app/node_modules/.bin/next dev" };

describe("launchersOf", () => {
  it("watches npm as well as next dev", () => {
    for (const command of ["npm run dev", "node /usr/local/bin/npm run dev", "/opt/node/bin/node /opt/node/lib/node_modules/npm/bin/npm-cli.js run dev"]) {
      expect(from({ 30: next, 20: { ppid: 10, command }, 10: { ppid: 1, command: "-zsh" } }), command).toEqual([30, 20]);
    }
  });
  it("goes through the shell npm runs the script in", () => {
    expect(from({ 30: next, 20: { ppid: 15, command: "sh -c next dev" }, 15: { ppid: 10, command: "npm run dev" }, 10: { ppid: 1, command: "-zsh" } })).toEqual([30, 20, 15]);
  });
  it("doesn't watch a terminal or a script that only started it", () => {
    for (const command of ["-zsh", "/bin/zsh -c npm run dev &", "bash start-portal.sh"]) {
      expect(from({ 30: next, 20: { ppid: 1, command } }), command).toEqual([30]);
    }
  });
  it("watches the direct parent when nothing can be looked up", () => {
    expect(from({})).toEqual([30]);
  });
});
