import { describe, expect, it } from "vitest";
import { MIN_TASKS, buildBenchmarks, clientBenchmark, ratioText, typeBenchmark, workKind, type FinishedTask, type WorkKind } from "./benchmarks-core";

const task = (p: Partial<FinishedTask> = {}): FinishedTask => ({ projectId: "p1", projectType: "VR", clientId: "c1", title: "Login screen", points: 2, hours: 24, ...p });
const many = (n: number, p: Partial<FinishedTask> = {}) => Array.from({ length: n }, () => task(p));

describe("workKind", () => {
  it.each<[string, WorkKind]>([
    ["Login screen", "accounts"],
    ["User registration: Reset password by email link", "accounts"],
    ["Checkout: Card payment through Stripe", "payments"],
    ["Order history page", "payments"],
    ["Test the login flow", "testing"],
    ["Fix checkout bug", "testing"],
    ["Latest news page", "screens"],
    ["Environment setup", "devops"],
    ["Museum environment lighting", "art"],
    ["3D model of the engine", "art"],
    ["Data model for bookings", "other"],
    ["Hand tracking and grab interaction", "xr"],
    ["Photon multiplayer lobby", "realtime"],
    ["Sales dashboard with charts", "reports"],
    ["Push notifications", "notifications"],
    ["Build the booking form", "screens"],
    ["Wireframes for onboarding", "design"],
    ["Reduce draw calls", "performance"],
    ["SAP integration", "integration"],
    ["Zzz", "other"],
  ])("%s is %s", (title, kind) => {
    expect(workKind(title)).toBe(kind);
  });
});

describe("buildBenchmarks", () => {
  it("compares logged days with the estimate, all tasks together", () => {
    // 5 tasks of 2 points at 3 days, and one of 10 points at 10 days: 25 of 20 days.
    const b = buildBenchmarks([...many(5), task({ projectId: "p2", points: 10, hours: 80 })], []);
    expect(b.all).toMatchObject({ tasks: 6, projects: 2, estimatedDays: 20, actualDays: 25, ratio: 1.25 });
    expect(b.all?.days).toEqual({ low: 3, typical: 3, high: 3 });
    expect(b.byType.VR.ratio).toBe(1.25);
    expect(b.byTypeAndKind["VR|accounts"].tasks).toBe(6);
  });

  it("says nothing below the minimum", () => {
    const b = buildBenchmarks([...many(MIN_TASKS - 1), ...many(MIN_TASKS - 1, { projectType: "AR" })], []);
    expect(b.byType).toEqual({});
    expect(b.all?.tasks).toBe(2 * (MIN_TASKS - 1));
    expect(buildBenchmarks([], []).all).toBeNull();
  });

  it("leaves out tasks with no hours, no estimate or an obvious typing mistake, and counts them", () => {
    const b = buildBenchmarks([...many(5), task({ hours: 0 }), task({ points: 0 }), task({ hours: 2 * 8 * 11 }), task({ points: 5, hours: 3 })], []);
    expect(b).toMatchObject({ measured: 5, leftOut: 2, noHours: 1 });
    expect(b.all?.ratio).toBe(1.5);
  });

  it("adds up SPI over closed sprints, by type and overall", () => {
    const s = (projectType: string | null, planned: number, earned: number) => ({ projectType, clientId: null, planned, earned });
    expect(buildBenchmarks([], [s("VR", 10, 10), s("VR", 30, 20), s(null, 10, 10), s("AR", 0, 0)]).spi).toEqual({ ALL: { spi: 0.8, sprints: 4 }, VR: { spi: 0.75, sprints: 2 } });
  });
});

describe("choosing a benchmark", () => {
  const b = buildBenchmarks([...many(5), ...many(5, { projectType: "AR", title: "Card payment", hours: 32 })], []);
  it("prefers the same project type, then any type", () => {
    expect(typeBenchmark(b, "VR")).toMatchObject({ sameType: true, benchmark: { ratio: 1.5, tasks: 5 } });
    expect(typeBenchmark(b, "WEBXR")).toMatchObject({ sameType: false, benchmark: { tasks: 10 } });
    expect(typeBenchmark(b, null)?.sameType).toBe(false);
  });
  it("gives one client's record only when there's enough of it", () => {
    expect(clientBenchmark(many(5), [{ projectType: "VR", clientId: "c1", planned: 10, earned: 9 }], "c1")).toMatchObject({ benchmark: { ratio: 1.5 }, spi: 0.9 });
    expect(clientBenchmark(many(5), [], "c2")).toBeNull();
  });
});

describe("ratioText", () => {
  it("doesn't make a point of 5%", () => {
    expect(ratioText(1.04)).toBe("about the estimate");
    expect(ratioText(1.3)).toBe("1.3× the estimate");
    expect(ratioText(0.8)).toBe("0.8× the estimate");
  });
});
