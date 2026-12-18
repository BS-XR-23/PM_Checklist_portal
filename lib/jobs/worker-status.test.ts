import { describe, expect, it } from "vitest";
import { isWorkerAlive, parseHeartbeat, schedulerStatus, type WorkerHeartbeat } from "./worker-status";

const now = new Date("2026-12-18T10:00:00Z");
const ago = (d: Date) => `${Math.round((now.getTime() - d.getTime()) / 1000)} s ago`;
const hb: WorkerHeartbeat = { host: "srv1", pid: 42, commit: "abc123", startedAt: "2026-12-18T09:00:00Z", stoppedAt: null };
const status = (o: Partial<Parameters<typeof schedulerStatus>[0]>) =>
  schedulerStatus({ webJobsEnabled: false, webCommit: "abc123", heartbeat: hb, heartbeatAt: new Date(now.getTime() - 30_000), now, ago, ...o });

describe("parseHeartbeat", () => {
  it("reads a heartbeat and rejects anything else", () => {
    expect(parseHeartbeat(hb)).toEqual(hb);
    expect(parseHeartbeat({ ...hb, stoppedAt: "2026-12-18T09:59:00Z" })?.stoppedAt).toBe("2026-12-18T09:59:00Z");
    for (const bad of [null, undefined, 5, "x", {}, { ...hb, pid: "42" }]) expect(parseHeartbeat(bad)).toBeNull();
  });
});

describe("schedulerStatus", () => {
  it("worker seen in the last 3 minutes: on", () => {
    const s = status({});
    expect(s.tone).toBe("ok");
    expect(s.headline).toMatch(/jobs worker runs them/);
    expect(s.notes[0]).toMatch(/srv1.*process 42.*last seen 30 s ago/);
  });

  it("worker on an older build than the web app: warns to restart it", () => {
    const s = status({ webCommit: "def456" });
    expect(s.tone).toBe("warn");
    expect(s.notes.join(" ")).toMatch(/build abc123, the web app def456: restart the worker/);
  });

  it("worker and JOBS_ENABLED both on: the web app stands aside", () => {
    const s = status({ webJobsEnabled: true });
    expect(s.tone).toBe("ok");
    expect(s.notes.join(" ")).toMatch(/stands aside while the worker runs/);
  });

  it("worker silent for over 3 minutes", () => {
    const late = { heartbeatAt: new Date(now.getTime() - 4 * 60_000) };
    expect(status({ ...late }).tone).toBe("bad");
    expect(status({ ...late }).notes[0]).toMatch(/last seen 240 s ago/);
    // The web app still runs them: a warning, not an outage.
    expect(status({ ...late, webJobsEnabled: true })).toMatchObject({ tone: "warn", headline: expect.stringMatching(/web app runs them/) });
  });

  it("worker stopped cleanly", () => {
    const s = status({ heartbeat: { ...hb, stoppedAt: "2026-12-18T09:59:00Z" } });
    expect(s.tone).toBe("bad");
    expect(s.notes[0]).toMatch(/stopped 60 s ago/);
  });

  it("no worker ever: the web app's own setting decides", () => {
    expect(status({ heartbeat: null, heartbeatAt: null, webJobsEnabled: true })).toMatchObject({ tone: "ok", notes: [] });
    expect(status({ heartbeat: null, heartbeatAt: null })).toMatchObject({ tone: "warn", headline: expect.stringMatching(/^Off/) });
  });
});

describe("isWorkerAlive", () => {
  it("is alive with a heartbeat in the last 3 minutes and no stop", () => {
    expect(isWorkerAlive(hb, new Date(now.getTime() - 179_000), now)).toBe(true);
    expect(isWorkerAlive(hb, new Date(now.getTime() - 181_000), now)).toBe(false);
    expect(isWorkerAlive({ ...hb, stoppedAt: "2026-12-18T09:59:59Z" }, now, now)).toBe(false);
    expect(isWorkerAlive(null, now, now)).toBe(false);
    expect(isWorkerAlive(hb, null, now)).toBe(false);
  });
});
