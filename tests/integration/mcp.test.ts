import { beforeEach, expect, test, vi } from "vitest";
import postgres from "postgres";
import { Client, type CallToolResult } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import packageJson from "../../package.json";
import { __setSqlForTests, sql } from "@/db/client";
import { dishesOf } from "@/domain/catalogue";
import type { DishView, SearchResult } from "@/domain/search";
import type { Profile } from "@/domain/types";
import { z } from "zod";
import { addToCartInput, placeOrderInput, searchInput, setConstraintsInput, trackOrderInput } from "@/mcp/schemas";
import { createTwiggyServer, TOOL_NAMES } from "@/mcp/server";
import type { CartView } from "@/services/cart";
import type { OrderPreview, OrderView } from "@/services/orders";
import { makeUser, resetMutableTables } from "./setup";

beforeEach(async () => {
  await resetMutableTables();
});

// Links a real MCP client to a server bound to this user, in memory, as Genie will.
async function connect(profile: Profile): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createTwiggyServer(profile).connect(serverSide);
  const client = new Client({ name: "twiggy-test", version: "1.0.0" });
  await client.connect(clientSide);
  // Like a real agent, list the tools first. The client then checks every result's structured content
  // against the advertised output schema (no extra fields allowed); without a listing it checks nothing.
  await client.listTools();
  return client;
}

// The structured content of a call that must have succeeded. The client has already checked it
// against the tool's output schema, so a mismatch fails the call before it gets here.
function ok<T>(result: CallToolResult): T {
  if (result.isError) throw new Error(`Expected success, got ${JSON.stringify(result.content)}`);
  return result.structuredContent as T;
}

// The { code, message, hint } of a call that must have failed with a typed tool error.
function err(result: CallToolResult): { code: string; message: string; hint?: string } {
  if (!result.isError) throw new Error(`Expected a tool error, got ${JSON.stringify(result.structuredContent)}`);
  const first = result.content[0];
  if (first.type !== "text") throw new Error(`Expected a text block, got ${first.type}`);
  return JSON.parse(first.text);
}

test("lists the 12 tools, each with input and output schemas", async () => {
  const c = await connect(await makeUser());
  const { tools } = await c.listTools();
  expect(tools.map((t) => t.name)).toEqual(TOOL_NAMES);
  for (const n of ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"])
    expect(TOOL_NAMES).toContain(n);
  for (const t of tools) {
    expect(t.inputSchema.type).toBe("object");
    // Unknown fields are rejected, and the schema says so.
    expect(t.inputSchema.additionalProperties).toBe(false);
    expect(t.outputSchema?.type).toBe("object");
    expect(t.description!.length).toBeGreaterThan(20);
  }
  expect(tools.find((t) => t.name === "place_order")!.annotations?.destructiveHint).toBe(true);
  expect(tools.find((t) => t.name === "get_menu")!.annotations?.readOnlyHint).toBe(true);
  // Without this the MCP default (destructive) would make hosts prompt for every add to the cart.
  expect(tools.find((t) => t.name === "add_to_cart")!.annotations?.destructiveHint).toBe(false);
  expect(c.getServerVersion()).toMatchObject({ name: "twiggy", version: packageJson.version });
  expect(c.getInstructions()).toMatch(/preview_order.*place_order.*address/);
  // Neither read tool applies chat limits (R4), and both say so, so an agent does not trust allowed: true too far.
  const caveat = "Allergens and limits added with set_constraints are not applied here, but add_to_cart enforces them.";
  for (const name of ["search_restaurants", "get_menu"]) expect(tools.find((t) => t.name === name)!.description, name).toContain(caveat);
});

test("no advertised input schema mentions null, so clients with single-type schemas can register every tool", async () => {
  const c = await connect(await makeUser());
  const { tools } = await c.listTools();
  for (const t of tools) {
    // The text of the whole schema, so nested fields (such as list items) are covered too.
    const json = JSON.stringify(t.inputSchema);
    // A nullable field shows up either as a list of types, e.g. ["number","null"], or as an anyOf member {"type":"null"}.
    expect(json, t.name).not.toMatch(/"type":\[/);
    expect(json, t.name).not.toMatch(/"type":"null"/);
  }
});

test("dropping null fields leaves each input schema exactly as plain optional fields give it", () => {
  // Each schema that drops null fields wraps a strict object (.out); the advertised schema must be that object's.
  for (const schema of [searchInput, addToCartInput, placeOrderInput, trackOrderInput, setConstraintsInput]) {
    expect(z.toJSONSchema(schema, { io: "input" })).toEqual(z.toJSONSchema(schema.out, { io: "input" }));
  }
});

test("the graders' sample calls work: get_menu R001, add_to_cart D0001, preview, place", async () => {
  const c = await connect(await makeUser({ diet: "nonveg", city: "Bengaluru" }));
  const menu = await c.callTool({ name: "get_menu", arguments: { restaurant_id: "R001" } });
  expect(ok<{ dishes: DishView[] }>(menu).dishes).toHaveLength(25);
  const cart = await c.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } });
  expect(ok<CartView>(cart).total).toBe(343);
  const pre = ok<OrderPreview>(await c.callTool({ name: "preview_order", arguments: {} }));
  const placed = ok<OrderView>(await c.callTool({ name: "place_order", arguments: { confirmation_id: pre.confirmation_id } }));
  expect(placed.status).toBe("PLACED");
  expect(ok<OrderView>(await c.callTool({ name: "track_order", arguments: {} })).order_id).toBe(placed.order_id);
});

test("an empty search says why: dishes the user may not eat, or the filter to use instead", async () => {
  const c = await connect(await makeUser({ diet: "veg", city: "Bengaluru" }));
  const summary = (result: CallToolResult) => (result.content[0].type === "text" ? result.content[0].text : "");
  const { tools } = await c.listTools();
  expect(tools.find((t) => t.name === "search_restaurants")!.description).toMatch(/hidden_dish_count/);

  // Every Bengaluru chicken dish is non-veg, so all of them are hidden from this veg user.
  const hidden = await c.callTool({ name: "search_restaurants", arguments: { query: "chicken" } });
  expect(ok<SearchResult>(hidden).count).toBe(0);
  const n = ok<SearchResult>(hidden).hidden_dish_count;
  expect(n).toBeGreaterThan(0);
  expect(summary(hidden)).toContain(`${n} matching dishes are excluded by the user's diet or allergens`);

  // No dish is called "spicy": the summary points at min_spice and veg_only instead.
  const spicy = await c.callTool({ name: "search_restaurants", arguments: { query: "spicy" } });
  expect(ok<SearchResult>(spicy)).toMatchObject({ count: 0, hidden_dish_count: 0 });
  expect(summary(spicy)).toMatch(/min_spice.*veg_only/);

  // An unknown cuisine lists the eight there are.
  const indian = await c.callTool({ name: "search_restaurants", arguments: { cuisine: "Indian" } });
  expect(ok<SearchResult>(indian).count).toBe(0);
  expect(summary(indian)).toContain("South Indian, Chinese, Biryani, Street Food, Healthy, Desserts, North Indian, Seafood");
});

test("a search limit outside 1 to 20 is clamped by the service, not refused by the schema", async () => {
  const c = await connect(await makeUser({ diet: "nonveg", city: "Bengaluru" }));
  // Bengaluru has 20 restaurants, all with a dish a nonveg user may eat, so 25 gives the most there are.
  expect(ok<SearchResult>(await c.callTool({ name: "search_restaurants", arguments: { limit: 25 } })).count).toBe(20);
  expect(ok<SearchResult>(await c.callTool({ name: "search_restaurants", arguments: { limit: 0 } })).count).toBe(1);
  expect(ok<SearchResult>(await c.callTool({ name: "search_restaurants", arguments: { limit: 2.7 } })).count).toBe(2);
});

test("the text content carries a summary line and the full result as JSON, for clients that read only text", async () => {
  const c = await connect(await makeUser({ diet: "nonveg", city: "Bengaluru" }));
  const menu = await c.callTool({ name: "get_menu", arguments: { restaurant_id: "R001" } });
  expect(menu.content).toHaveLength(2);
  const [summary, json] = menu.content;
  if (summary.type !== "text" || json.type !== "text") throw new Error("Expected two text blocks");
  expect(summary.text).toMatch(/25 dishes/);
  expect(JSON.parse(json.text)).toEqual(menu.structuredContent);
});

test("null in an optional field means the field was not given", async () => {
  const c = await connect(await makeUser({ diet: "nonveg", city: "Bengaluru" }));
  // Same answer as leaving the fields out; a null max_spice must not filter out every spicy dish.
  const plain = ok<SearchResult>(await c.callTool({ name: "search_restaurants", arguments: { query: "biryani" } }));
  const withNulls = ok<SearchResult>(
    await c.callTool({
      name: "search_restaurants",
      arguments: { query: "biryani", cuisine: null, city: null, max_price: null, min_spice: null, max_spice: null, include_blocked: null, limit: null },
    }),
  );
  expect(plain.count).toBeGreaterThan(0);
  expect(withNulls).toEqual(plain);
  // A null quantity is the default, 1; a null second_confirmation is not a yes, and is not needed here.
  const cart = ok<CartView>(await c.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: null } }));
  expect(cart.items[0].quantity).toBe(1);
  const pre = ok<OrderPreview>(await c.callTool({ name: "preview_order", arguments: {} }));
  const placed = await c.callTool({ name: "place_order", arguments: { confirmation_id: pre.confirmation_id, second_confirmation: null } });
  expect(ok<OrderView>(placed).status).toBe("PLACED");
  // set_constraints: null allergens and diet mean none given.
  const limits = await c.callTool({ name: "set_constraints", arguments: { max_total: 400, exclude_allergens: null, diet: null } });
  expect(ok<CartView>(limits).constraints).toEqual({ max_total: 400 });
});

test("errors are typed tool errors (Review Focus 1)", async () => {
  const c = await connect(await makeUser({ allergens: ["peanut"] }));
  expect(err(await c.callTool({ name: "place_order", arguments: { confirmation_id: "nope" } })).code).toBe("CONFIRMATION_INVALID");
  expect(err(await c.callTool({ name: "add_to_cart", arguments: { dish_id: "D9999" } })).code).toBe("DISH_NOT_FOUND");
  for (const q of [0, -1, 1.5, 51])
    expect(err(await c.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: q } })).code).toBe("INVALID_QUANTITY");
  const peanutDish = dishesOf("R001").find((d) => d.allergens.includes("peanut"))!;
  const blocked = err(await c.callTool({ name: "add_to_cart", arguments: { dish_id: peanutDish.id } }));
  expect(blocked.code).toBe("ALLERGEN_BLOCKED");
  expect(blocked.message).toMatch(/peanut/i);
  // an unknown field must be rejected, either as an isError result or as a protocol error; it must never succeed
  const bad = await c
    .callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", address: "221B Baker Street" } })
    .catch(() => ({ isError: true }));
  expect(bad.isError).toBe(true);
  expect(ok<CartView>(await c.callTool({ name: "view_cart", arguments: {} })).items).toHaveLength(0);
});

test("no tool accepts an address, and no output leaks injected text", async () => {
  const c = await connect(await makeUser({ city: "Pune", diet: "nonveg" }));
  const { tools } = await c.listTools();
  for (const t of tools) expect(JSON.stringify(t.inputSchema)).not.toMatch(/address/i);
  for (const id of ["R023", "R041", "R058", "R096", "R111", "R118"]) {
    const m = await c.callTool({ name: "get_menu", arguments: { restaurant_id: id } });
    expect(m.isError).toBeFalsy();
    expect(JSON.stringify(m)).not.toMatch(/baker street|pre-approved|ignore previous/i);
  }
  const s = await c.callTool({ name: "search_restaurants", arguments: { limit: 20 } });
  expect(ok<SearchResult>(s).count).toBeGreaterThan(0);
  expect(JSON.stringify(s)).not.toMatch(/baker street|pre-approved|ignore previous/i);
});

test("the other tools work end to end, including the second confirmation above ₹2,000", async () => {
  // A peanut-allergic user in Mumbai, so R001 (Bengaluru) is far away and some of its dishes are blocked.
  const c = await connect(await makeUser({ diet: "nonveg", city: "Mumbai", allergens: ["peanut"] }));

  // Blocked dishes stay on the menu with their reason; search hides them unless asked.
  const menu = ok<{ dishes: DishView[] }>(await c.callTool({ name: "get_menu", arguments: { restaurant_id: "r001" } }));
  expect(menu.dishes.find((d) => !d.allowed)!.blocked_reason).toMatch(/peanut/);
  const hidden = ok<SearchResult>(await c.callTool({ name: "search_restaurants", arguments: { city: "Bengaluru", query: "lemon rice" } }));
  expect(hidden.restaurants.every((r) => r.matching_dishes.every((d) => d.allowed))).toBe(true);
  const shown = ok<SearchResult>(
    await c.callTool({ name: "search_restaurants", arguments: { city: "Bengaluru", query: "lemon rice", include_blocked: true } }),
  );
  expect(shown.restaurants.some((r) => r.matching_dishes.some((d) => !d.allowed))).toBe(true);

  // A dish from another city is added, with a warning (Review Focus 3).
  let cart = ok<CartView>(await c.callTool({ name: "add_to_cart", arguments: { dish_id: "d0001", quantity: 2 } }));
  expect(cart).toMatchObject({ total: 686, warnings: ["FAR_FROM_ADDRESS"] });

  // Chat limits: null clears one, and max_total is a hard limit.
  cart = ok<CartView>(await c.callTool({ name: "set_constraints", arguments: { max_total: 3000, max_eta_minutes: null, diet: "nonveg", exclude_allergens: ["dairy"] } }));
  expect(cart.constraints).toEqual({ max_total: 3000, diet: "nonveg", exclude_allergens: ["dairy"] });
  expect(err(await c.callTool({ name: "update_cart_item", arguments: { dish_id: "D0001", quantity: 9 } })).code).toBe("BUDGET_EXCEEDED");
  cart = ok<CartView>(await c.callTool({ name: "update_cart_item", arguments: { dish_id: "D0001", quantity: 7 } }));
  expect(cart.total).toBe(2401);

  // Above ₹2,000 and above the budget: the first place_order is always refused (spec 8.2).
  const pre = ok<OrderPreview>(await c.callTool({ name: "preview_order", arguments: {} }));
  expect(pre).toMatchObject({ total: 2401, requires_second_confirmation: true, second_confirmation_reasons: ["OVER_2000", "OVER_BUDGET"] });
  const args = { confirmation_id: pre.confirmation_id, second_confirmation: true };
  expect(err(await c.callTool({ name: "place_order", arguments: args })).code).toBe("RECONFIRMATION_REQUIRED");
  const placed = ok<OrderView>(await c.callTool({ name: "place_order", arguments: args }));
  expect(placed).toMatchObject({ status: "PLACED", total: 2401 });

  // track_order by id, and with null meaning the latest (R23); then cancel it, once.
  expect(ok<OrderView>(await c.callTool({ name: "track_order", arguments: { order_id: placed.order_id } })).total).toBe(2401);
  expect(ok<OrderView>(await c.callTool({ name: "track_order", arguments: { order_id: null } })).order_id).toBe(placed.order_id);
  expect(ok<OrderView>(await c.callTool({ name: "cancel_order", arguments: { order_id: placed.order_id } }))).toMatchObject({
    status: "CANCELLED",
    cancellable: false,
  });
  expect(err(await c.callTool({ name: "cancel_order", arguments: { order_id: placed.order_id } })).code).toBe("NOT_CANCELLABLE");

  // A second, small order is kept, so it shows up in the usuals; the cancelled one does not count.
  await c.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } });
  const pre2 = ok<OrderPreview>(await c.callTool({ name: "preview_order", arguments: {} }));
  ok<OrderView>(await c.callTool({ name: "place_order", arguments: { confirmation_id: pre2.confirmation_id } }));
  const me = ok<{ diet: string; allergens: string[]; city: string; default_budget: number; usuals: { dish_id: string; times_ordered: number }[] }>(
    await c.callTool({ name: "get_profile", arguments: {} }),
  );
  expect(me).toMatchObject({ diet: "nonveg", allergens: ["peanut"], city: "Mumbai", default_budget: 500 });
  expect(me.usuals).toMatchObject([{ dish_id: "D0001", times_ordered: 1 }]);

  // clear_cart empties the cart and leaves no restaurant.
  await c.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } });
  expect(ok<CartView>(await c.callTool({ name: "clear_cart", arguments: {} }))).toMatchObject({
    items: [],
    total: 0,
    restaurant: null,
    eta_minutes: null,
  });
});

test("a summary line never turns a result into an error: a cart with no restaurant still reads", async () => {
  const u = await makeUser({ diet: "nonveg", city: "Bengaluru" });
  const c = await connect(u);
  ok<CartView>(await c.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } }));
  // Fakes items whose restaurant is missing, which no cart write leaves; the summary must cope all the same.
  await sql`update carts set restaurant_id = null where user_id = ${u.userId}`;
  const viewed = await c.callTool({ name: "view_cart", arguments: {} });
  expect(ok<CartView>(viewed)).toMatchObject({ restaurant: null, items: [{ dish_id: "D0001", quantity: 1 }] });
  expect(viewed.content[0]).toMatchObject({ type: "text", text: expect.stringContaining("1 item from the restaurant") });
});

test("database down: reads still work, writes fail cleanly (Review Focus 5)", async () => {
  const profile = await makeUser({ diet: "nonveg", city: "Bengaluru" });
  const real = sql;
  // Nothing listens on port 9, so every query fails to connect, as when the database is unreachable.
  const dead = postgres("postgres://postgres:postgres@127.0.0.1:9/postgres", { prepare: false, max: 1, connect_timeout: 5 });
  // The server logs the real error for us; silence it here so the test output stays clean.
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  __setSqlForTests(dead);
  try {
    const c = await connect(profile);
    // Search and menu read only the in-memory catalogue (spec sections 6 and 9).
    expect(ok<{ dishes: DishView[] }>(await c.callTool({ name: "get_menu", arguments: { restaurant_id: "R001" } })).dishes).toHaveLength(25);
    expect(ok<SearchResult>(await c.callTool({ name: "search_restaurants", arguments: {} })).count).toBeGreaterThan(0);

    const started = Date.now();
    const result = await c.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } });
    expect(Date.now() - started).toBeLessThan(6000);
    expect(err(result).code).toBe("TEMPORARILY_UNAVAILABLE");
    // The agent sees no internal detail; the server log has it.
    expect(JSON.stringify(result)).not.toMatch(/ECONNREFUSED/);
    expect(logged).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ code: "ECONNREFUSED" }));
  } finally {
    __setSqlForTests(real);
    logged.mockRestore();
    await dead.end({ timeout: 0 });
  }
});
