import { defineConfig, configDefaults } from "vitest/config";
import path from "path";

// tests/*.integration.test.ts create and delete real rows. They only run
// when RUN_DB_TESTS=1 is set *and* the database is staging — load
// .env.staging into the environment first (see README "Testing"). A plain
// `npm test` runs the DB-free unit tests only, so it can never write to the
// database local .env points at.
const runDbTests = process.env.RUN_DB_TESTS === "1";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  test: {
    environment: "node",
    exclude: runDbTests ? configDefaults.exclude : [...configDefaults.exclude, "tests/**"],
    setupFiles: runDbTests ? ["./tests/db-guard.ts"] : [],
    // Integration tests hit the real (remote, pooled) Supabase DB with
    // several sequential round trips per test; the 5s default is too tight
    // under normal network latency.
    testTimeout: runDbTests ? 90000 : 15000,
    hookTimeout: runDbTests ? 120000 : 10000,
    // DB-touching integration test files each open their own PrismaClient;
    // running them as parallel workers multiplies connection_limit across
    // processes and can exceed Supabase's pooler cap. Run files sequentially
    // instead of shrinking connection_limit for every consumer (including
    // the dev server) to compensate.
    fileParallelism: false,
  },
});
