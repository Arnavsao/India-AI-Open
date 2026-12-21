import postgres from "postgres";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
}

// Without DATABASE_URL we still build a real client, pointed at a host that can never resolve
// (".invalid" is reserved). Importing never throws, so `next build` works, and every query fails
// fast with an error naming "missing-database-url.invalid".
const url = process.env.DATABASE_URL || "postgres://missing-database-url.invalid/postgres";

// `let` so tests can swap the connection (Task 10). Always use the imported `sql` at call time; never copy it.
// eslint-disable-next-line prefer-const -- reassigned by the test-only swap added in Task 10
export let sql = postgres(url, {
  prepare: false, // required for Supabase's connection pooler
  max: 5,
  connect_timeout: 5, // seconds
  idle_timeout: 20, // seconds
});
