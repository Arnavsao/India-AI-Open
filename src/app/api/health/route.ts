import { sql } from "@/db/client";

// Plain code, not the shared `handle` helper: this route needs its own body shape ({ ok, db }) and no auth.
// Vercel's daily cron calls it, so the free Supabase project sees traffic and is not paused.
export async function GET(): Promise<Response> {
  try {
    await sql`select 1`;
    return Response.json({ ok: true, db: true });
  } catch (error) {
    // Why: the log keeps the real error; the body gives callers no internal detail.
    console.error("health check failed", error);
    return Response.json({ ok: false, db: false }, { status: 503 });
  }
}
