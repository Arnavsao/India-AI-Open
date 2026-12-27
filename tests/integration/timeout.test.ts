import { beforeEach, expect, test, vi } from "vitest";
import postgres from "postgres";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { sql } from "@/db/client";
import { createTwiggyServer } from "@/mcp/server";
import { addToCart, getCart } from "@/services/cart";
import { makeUser, resetMutableTables } from "./setup";

// The migration 20261225000000_statement_timeout.sql sets statement_timeout on the role the app connects as.

beforeEach(async () => {
  await resetMutableTables();
});

test("a new connection starts with the 4 s statement timeout", async () => {
  // A role setting applies when a session starts, so this opens a session of its own.
  const fresh = postgres(process.env.DATABASE_URL!, { prepare: false, max: 1 });
  try {
    const [row] = await fresh`show statement_timeout`;
    expect(row.statement_timeout).toBe("4s");
  } finally {
    await fresh.end();
  }
});

test("a query that runs past 4 s is cancelled", async () => {
  const started = Date.now();
  // 57014 is Postgres's query_canceled.
  await expect(sql`select pg_sleep(5)`).rejects.toMatchObject({ code: "57014" });
  expect(Date.now() - started).toBeLessThan(5000);
});

test("add_to_cart stuck behind a held cart lock answers TEMPORARILY_UNAVAILABLE within 6 s", { timeout: 10000 }, async () => {
  const profile = await makeUser({ diet: "nonveg" });
  await addToCart(profile, "D0001");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createTwiggyServer(profile).connect(serverSide);
  const client = new Client({ name: "timeout-test", version: "1.0.0" });
  await client.connect(clientSide);
  // The server logs the real error for us; silence it here so the test output stays clean.
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    // Another transaction holds the user's cart row, as a stalled write would, while the tool waits for it.
    const { result, ms } = await sql.begin(async (tx) => {
      await tx`select 1 from carts where user_id = ${profile.userId} for update`;
      const started = Date.now();
      const result = await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } });
      return { result, ms: Date.now() - started };
    });
    expect(ms).toBeLessThan(6000);
    expect(result.isError).toBe(true);
    const first = result.content[0];
    expect(first.type === "text" ? JSON.parse(first.text).code : first.type).toBe("TEMPORARILY_UNAVAILABLE");
    expect(logged).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ code: "57014" }));
  } finally {
    logged.mockRestore();
  }
  // The cancelled add was rolled back, so the cart is as it was.
  expect((await getCart(profile)).items).toMatchObject([{ dish_id: "D0001", quantity: 1 }]);
});
