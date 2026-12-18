import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildWorker } from "./build-worker.mjs";

describe("buildWorker", () => {
  it("bundles the app's code, keeps packages external and stubs the Next-only modules", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "jobs-worker-"));
    try {
      const out = await buildWorker({ outfile: path.join(dir, "jobs-worker.cjs") });
      const code = readFileSync(out, "utf8");
      const required = new Set([...code.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1]));
      expect(required.has("@prisma/client")).toBe(true);
      expect(required.has("server-only")).toBe(false);
      expect(required.has("next/cache")).toBe(false);
      // App code is inside the bundle, never required by path or alias.
      expect([...required].some((r) => r.startsWith("@/") || r.startsWith("."))).toBe(false);
      expect(code).toContain("weekly-status-report");
      expect(code).toContain("function revalidatePath() {");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
