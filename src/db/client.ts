import postgres from "postgres";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
}

// Without DATABASE_URL we still build a real client, pointed at a host that can never resolve
// (".invalid" is reserved). Importing never throws, so `next build` works, and every query fails
// fast with an error naming "missing-database-url.invalid".
const url = process.env.DATABASE_URL || "postgres://missing-database-url.invalid/postgres";

// `let` so a test can swap the connection (see __setSqlForTests). Always use the imported `sql` at call time; never copy it.
export let sql = postgres(url, {
  prepare: false, // required for Supabase's connection pooler
  max: 5,
  // One query at a time on each connection. The driver's default sends up to 100 without waiting for answers, and
  // Supabase's pooler, which lends a server connection per transaction, then loses track: under parallel requests
  // queries waited forever.
  max_pipeline: 1,
  connect_timeout: 5, // seconds
  idle_timeout: 20, // seconds
});

// Test only: points every service at another connection, e.g. a dead port to simulate the database being down.
// The caller must put the real one back. Never called by app code.
export function __setSqlForTests(next: postgres.Sql): void {
  sql = next;
}
