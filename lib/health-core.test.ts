import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { cached, checkHealth } from "./health-core";

describe("checkHealth", () => {
  const log = vi.fn();
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(log); });
  afterEach(() => { vi.restoreAllMocks(); log.mockReset(); });

  it("is ok when every migration of this build is applied, even if the database has newer ones", async () => {
    expect(await checkHealth(["a", "b"], async () => ["a", "b", "c"])).toEqual({ status: "ok" });
    expect(log).not.toHaveBeenCalled();
  });
  it("is down when the database is behind the code, and logs what is missing", async () => {
    expect(await checkHealth(["a", "b"], async () => ["a"])).toEqual({ status: "down", reason: "migrations" });
    expect(log.mock.calls[0][0]).toContain("b");
  });
  it("is down when the database fails or doesn't answer, without giving details away", async () => {
    expect(await checkHealth([], () => Promise.reject(new Error("password=secret")))).toEqual({ status: "down", reason: "database" });
    expect(await checkHealth([], () => new Promise(() => {}), 10)).toEqual({ status: "down", reason: "database" });
  });
});

describe("cached", () => {
  it("shares one check between calls until it expires", async () => {
    let t = 0;
    const check = vi.fn(async () => t);
    const get = cached(check, 10_000, () => t);
    expect(await Promise.all([get(), get(), get()])).toEqual([0, 0, 0]);
    t = 9_999;
    expect(await get()).toBe(0);
    t = 10_000;
    expect(await get()).toBe(10_000);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
