import { expect, test, vi } from "vitest";
import postgres from "postgres";
import { __setSqlForTests, sql } from "@/db/client";
import * as health from "@/app/api/health/route";

test("health: 200 when the database answers", async () => {
  const res = await health.GET();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, db: true });
});

test("health: 503 with no error detail when the database is down", async () => {
  const real = sql;
  // Port 9 refuses connections, so `select 1` throws.
  const dead = postgres("postgres://postgres:postgres@127.0.0.1:9/postgres", { prepare: false, max: 1, connect_timeout: 5 });
  // Silence the expected log so the test output stays clean.
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  __setSqlForTests(dead);
  try {
    const res = await health.GET();
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false, db: false });
    expect(text).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);
    expect(logged).toHaveBeenCalled();
  } finally {
    __setSqlForTests(real);
    logged.mockRestore();
    await dead.end({ timeout: 0 });
  }
});
