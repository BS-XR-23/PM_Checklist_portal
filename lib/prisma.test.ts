import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
});

// Each client has its own connection pool, and Next.js loads the module more
// than once per server (pages and API routes), so all copies must share one.
it("shares one client between copies of the module, in production too", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.resetModules();
  const first = (await import("./prisma")).prisma;
  vi.resetModules();
  const second = (await import("./prisma")).prisma;
  expect(second).toBe(first);
});
