// Loaded before integration tests (vitest.config.ts, RUN_DB_TESTS=1). Refuses
// to run against any database except the one named in DB_TEST_ALLOWED_REF —
// the staging project's ref — so a mistyped env can't write [TEST] rows into
// production (that happened once, 2026-10-15).
const url = process.env.DATABASE_URL ?? "";
const allowed = process.env.DB_TEST_ALLOWED_REF;
if (!allowed) {
  throw new Error("Integration tests need DB_TEST_ALLOWED_REF set to the staging Supabase project ref.");
}
if (!url.includes(allowed)) {
  throw new Error("DATABASE_URL is not the staging database named by DB_TEST_ALLOWED_REF; refusing to run integration tests.");
}
