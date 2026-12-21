import postgres from "postgres";

const url = process.env.DATABASE_URL;

// If DATABASE_URL is missing we must not throw at import time (it would break `next build`).
// Instead `sql` becomes a function that throws a clear error the first time anything calls it.
function missingDatabaseUrl(): never {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
}

// `let` so tests can swap the connection (Task 10). Always use the imported `sql` at call time; never copy it.
// eslint-disable-next-line prefer-const -- reassigned by the test-only swap added in Task 10
export let sql: postgres.Sql = url
  ? postgres(url, {
      prepare: false, // required for Supabase's connection pooler
      max: 5,
      connect_timeout: 5, // seconds
      idle_timeout: 20, // seconds
    })
  : (missingDatabaseUrl as unknown as postgres.Sql);
