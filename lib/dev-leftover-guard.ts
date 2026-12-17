// Development only, started from instrumentation.ts. `npm run dev` is a chain:
// npm → next dev → the server. Ctrl+C ends all of it, but killing only npm or
// `next dev` (kill -9, some editors and scripts) leaves the server running
// unseen, holding its database connections for days. The database allows few,
// so leftovers caused EMAXCONNSESSION errors. The server now exits when the
// process that launched it is gone.

import { execFileSync } from "node:child_process";

export type ProcessInfo = { ppid: number; command: string };

// npm itself, or the shell npm runs the script in. Not any other shell: a
// terminal or script may start the server and finish, meaning it to stay.
const NPM = /^(npm|node \S*\/npm(-cli\.js)?|\S*\/node \S*\/npm(-cli\.js)?) run |^(\S*\/)?sh -c .*next dev/;

/** The processes the server depends on: `next dev`, and npm above it if that's how it was started. */
export function launchersOf(parent: number, look: (pid: number) => ProcessInfo | null): number[] {
  const launchers = [parent];
  for (let pid = look(parent)?.ppid; pid && pid > 1; ) {
    const info = look(pid);
    if (!info || !NPM.test(info.command)) break;
    launchers.push(pid);
    pid = info.ppid;
  }
  return launchers;
}

function look(pid: number): ProcessInfo | null {
  try {
    const m = /^\s*(\d+)\s+(.*)$/.exec(execFileSync("ps", ["-o", "ppid=,command=", "-p", String(pid)], { encoding: "utf8" }).trim());
    return m ? { ppid: Number(m[1]), command: m[2] } : null;
  } catch {
    return null; // gone, or no `ps` (Windows): only the direct parent is watched
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 only asks
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __pmLeftoverGuard: ReturnType<typeof setInterval> | undefined;
}

export function startLeftoverGuard(everyMs = 2_000): void {
  if (globalThis.__pmLeftoverGuard || process.ppid <= 1) return;
  const launchers = launchersOf(process.ppid, look);
  globalThis.__pmLeftoverGuard = setInterval(() => {
    if (launchers.every(isAlive)) return;
    console.log("[dev] The process that started this server is gone; stopping so it doesn't keep database connections.");
    process.exit(0);
  }, everyMs);
  globalThis.__pmLeftoverGuard.unref();
}
