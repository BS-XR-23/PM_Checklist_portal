import { describe, expect, it } from "vitest";
import { DEFAULT_LIMIT, poolSettings } from "./db-pool";

const BASE = "postgresql://postgres.abcd:p%40ss%2Fw0rd@aws-0-ap-south-1.pooler.supabase.com:5432/postgres";
const prod = { NODE_ENV: "production" };

describe("poolSettings", () => {
  it("adds the server default when the URL has no limit", () => {
    const s = poolSettings(BASE, prod);
    expect(s).toMatchObject({ limit: DEFAULT_LIMIT.production, source: "default" });
    expect(new URL(s!.url).searchParams.get("connection_limit")).toBe("5");
  });
  it("uses the lower default in development and tests", () => {
    expect(poolSettings(BASE, { NODE_ENV: "development" })?.limit).toBe(2);
    expect(poolSettings(BASE, { NODE_ENV: "test" })?.limit).toBe(2);
    expect(poolSettings(BASE, {})?.limit).toBe(2);
  });
  it("takes DB_CONNECTION_LIMIT over the default", () => {
    expect(poolSettings(BASE, { ...prod, DB_CONNECTION_LIMIT: " 3 " })).toMatchObject({ limit: 3, source: "env" });
  });
  it("leaves a limit already in the URL alone, whatever DB_CONNECTION_LIMIT says", () => {
    const url = `${BASE}?pgbouncer=true&connection_limit=7&pool_timeout=20`;
    expect(poolSettings(url, { ...prod, DB_CONNECTION_LIMIT: "3" })).toEqual({ url, limit: 7, source: "url" });
  });
  it("ignores limits that aren't positive whole numbers", () => {
    for (const bad of ["0", "-2", "abc", "2.5", ""]) {
      expect(poolSettings(BASE, { ...prod, DB_CONNECTION_LIMIT: bad })).toMatchObject({ limit: 5, source: "default" });
    }
    expect(poolSettings(`${BASE}?connection_limit=0`, prod)).toMatchObject({ limit: 5, source: "default" });
  });
  it("keeps the rest of the URL as it was: password encoding and other options", () => {
    const s = poolSettings(`${BASE}?pgbouncer=true&sslmode=require`, prod)!;
    expect(s.url).toBe(`${BASE}?pgbouncer=true&sslmode=require&connection_limit=5`);
  });
  it("returns null without a usable URL", () => {
    expect(poolSettings(undefined, prod)).toBeNull();
    expect(poolSettings("", prod)).toBeNull();
    expect(poolSettings("not a url", prod)).toBeNull();
  });
});
