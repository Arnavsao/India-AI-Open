import { beforeEach, expect, test, vi } from "vitest";
import postgres from "postgres";
import { __setSqlForTests, sql } from "@/db/client";
import { clearTokenCache, createEvalUser, resolveToken, revokeTokenValue } from "@/services/auth";
import { STATUS_FOR } from "@/app/api/_lib/http";
import * as mcp from "@/app/mcp/route";
import * as evalToken from "@/app/api/eval/token/route";
import * as signup from "@/app/api/auth/signup/route";
import * as login from "@/app/api/auth/login/route";
import * as logout from "@/app/api/auth/logout/route";
import * as me from "@/app/api/me/route";
import * as tokens from "@/app/api/tokens/route";
import * as tokenById from "@/app/api/tokens/[id]/route";
import * as restaurants from "@/app/api/restaurants/route";
import * as menu from "@/app/api/restaurants/[id]/menu/route";
import * as cart from "@/app/api/cart/route";
import * as cartItems from "@/app/api/cart/items/route";
import * as cartItem from "@/app/api/cart/items/[dishId]/route";
import * as constraints from "@/app/api/cart/constraints/route";
import * as ordersPreview from "@/app/api/orders/preview/route";
import * as orders from "@/app/api/orders/route";
import * as order from "@/app/api/orders/[id]/route";
import * as cancel from "@/app/api/orders/[id]/cancel/route";
import { resetMutableTables } from "./setup";

beforeEach(async () => {
  await resetMutableTables();
  clearTokenCache();
});

// Requests built the way Next hands them to a route handler. The route functions are called directly; no server runs.
const post = (url: string, body: unknown, headers = {}) =>
  new Request("http://t" + url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const send = (method: string, url: string, body: unknown, headers = {}) =>
  new Request("http://t" + url, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = (url: string, headers = {}) => new Request("http://t" + url, { headers });
// The second argument Next passes to a route with dynamic segments.
const params = (values: Record<string, string>) => ({ params: Promise.resolve(values) });

test("eval token contract", async () => {
  const res = await evalToken.POST(post("/api/eval/token", { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }));
  expect(res.status).toBe(200); const body = await res.json(); expect(Object.keys(body)).toEqual(["token"]);
  expect((await resolveToken(body.token))?.profile.allergens).toEqual(["peanut"]);
  expect((await evalToken.POST(post("/api/eval/token", { diet: "keto", city: "Pune" }))).status).toBe(422);
  const textBudget = await (await evalToken.POST(post("/api/eval/token", { diet: "veg", city: "Pune", budget: "750" }))).json();
  expect((await resolveToken(textBudget.token))?.profile.default_budget).toBe(750);
  expect((await evalToken.POST(new Request("http://t/api/eval/token", { method: "POST", body: "not json" }))).status).toBe(422);
});

test("/mcp auth header shapes (Review Focus 4)", async () => {
  const { token } = await createEvalUser({ diet: "veg", city: "Pune" });
  const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } };
  const h = (auth?: string) => ({ accept: "application/json, text/event-stream", ...(auth ? { authorization: auth } : {}) });
  for (const auth of [`Bearer ${token}`, `bearer ${token}`, `Bearer   ${token} `]) expect((await mcp.POST(post("/mcp", init, h(auth)))).status).toBe(200);
  for (const auth of [undefined, "Bearer", "Bearer twg_wrong", `Basic ${token}`]) {
    const res = await mcp.POST(post("/mcp", init, h(auth))); expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer/); expect((await res.json()).error.code).toBe("UNAUTHORIZED"); }
});

test("/mcp: the exact 401 body, a revoked token, and GET and DELETE are behind the same check", async () => {
  const { token } = await createEvalUser({ diet: "veg", city: "Pune" });
  const res = await mcp.POST(post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { accept: "application/json, text/event-stream" }));
  expect(res.headers.get("www-authenticate")).toBe('Bearer realm="twiggy"');
  expect(await res.json()).toEqual({
    error: { code: "UNAUTHORIZED", message: "Send Authorization: Bearer <token>. Get a token from POST /api/eval/token." },
  });
  for (const method of ["GET", "DELETE"] as const) expect((await mcp[method](new Request("http://t/mcp", { method }))).status).toBe(401);

  await revokeTokenValue(token);
  const revoked = await mcp.POST(post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" }));
  expect(revoked.status).toBe(401);
});

test("a 2025-era client is served statelessly (Review Focus 2)", async () => {
  const { token } = await createEvalUser({ diet: "nonveg", city: "Bengaluru" });
  const h = { accept: "application/json, text/event-stream", authorization: `Bearer ${token}`, "mcp-protocol-version": "2025-06-18" };
  const res = await mcp.POST(post("/mcp", { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "add_to_cart", arguments: { dish_id: "D0001" } } }, h));
  expect(res.status).toBe(200); expect(await res.text()).toContain("343");
  // No session: the response names none, and the next request needs none.
  expect(res.headers.get("mcp-session-id")).toBeNull();
  const list = await mcp.POST(post("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/list" }, h));
  expect(await list.text()).toContain("search_restaurants");
});

test("/mcp is served on the production host, with no Origin header, as a server-side agent sends it", async () => {
  const { token } = await createEvalUser({ diet: "veg", city: "Pune" });
  const req = new Request("https://twiggy-example.vercel.app/mcp", {
    method: "POST",
    headers: {
      host: "twiggy-example.vercel.app",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const res = await mcp.POST(req);
  expect(res.status).toBe(200);
  expect(await res.text()).toContain("place_order");
});

test("a request the MCP SDK rejects is answered by the SDK and logged, so it shows in the server logs", async () => {
  const { token } = await createEvalUser({ diet: "veg", city: "Pune" });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const res = await mcp.POST(
      new Request("http://t/mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "text/plain", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    expect(res.status).toBe(415);
    expect(logged).toHaveBeenCalledWith("Twiggy MCP request rejected:", expect.objectContaining({ message: expect.stringMatching(/Content-Type/) }));
  } finally {
    logged.mockRestore();
  }
});

test("REST mirrors the services and maps errors to statuses", async () => {
  const { token } = await createEvalUser({ diet: "nonveg", city: "Bengaluru" }); const a = { authorization: `Bearer ${token}` };
  expect((await cartItems.POST(post("/api/cart/items", { dish_id: "D0001" }, a))).status).toBe(200);
  const pre = await (await ordersPreview.POST(post("/api/orders/preview", {}, a))).json();
  expect((await orders.POST(post("/api/orders", { confirmation_id: "nope" }, a))).status).toBe(422);
  expect((await orders.POST(post("/api/orders", { confirmation_id: pre.confirmation_id }, a))).status).toBe(200);
  expect((await orders.POST(post("/api/orders", { confirmation_id: pre.confirmation_id }, a))).status).toBe(409);
  expect((await cartItems.POST(post("/api/cart/items", { dish_id: "D0001" }))).status).toBe(401);
});

test("cart, orders and the dynamic routes, end to end", async () => {
  const { token } = await createEvalUser({ diet: "nonveg", city: "Bengaluru" });
  const a = { authorization: `Bearer ${token}` };

  expect((await (await cartItems.POST(post("/api/cart/items", { dish_id: "d0001", quantity: null }, a))).json()).total).toBe(343);
  const twice = await cartItem.PATCH(send("PATCH", "/api/cart/items/D0001", { quantity: 2 }, a), params({ dishId: "D0001" }));
  expect((await twice.json()).total).toBe(686);
  const tooMany = await cartItem.PATCH(send("PATCH", "/api/cart/items/D0001", { quantity: 51 }, a), params({ dishId: "D0001" }));
  expect(tooMany.status).toBe(422);
  expect((await tooMany.json()).error.code).toBe("INVALID_QUANTITY");

  const limited = await constraints.PUT(send("PUT", "/api/cart/constraints", { max_total: 700 }, a));
  expect((await limited.json()).constraints).toEqual({ max_total: 700 });
  const over = await cartItems.POST(post("/api/cart/items", { dish_id: "D0001" }, a));
  expect(over.status).toBe(422);
  expect(await over.json()).toMatchObject({ error: { code: "BUDGET_EXCEEDED", hint: expect.any(String) } });
  expect((await (await cart.GET(get("/api/cart", a))).json()).items).toHaveLength(1);

  // POSTs that take no input need no body at all.
  const pre = await (await ordersPreview.POST(new Request("http://t/api/orders/preview", { method: "POST", headers: a }))).json();
  expect(pre).toMatchObject({ total: 686, requires_second_confirmation: true, second_confirmation_reasons: ["OVER_BUDGET"] });
  const asked = await orders.POST(post("/api/orders", { confirmation_id: pre.confirmation_id }, a));
  expect(asked.status).toBe(428);
  expect((await asked.json()).error.code).toBe("RECONFIRMATION_REQUIRED");
  const placed = await (await orders.POST(post("/api/orders", { confirmation_id: pre.confirmation_id, second_confirmation: true }, a))).json();
  expect(placed).toMatchObject({ status: "PLACED", total: 686 });

  expect((await (await order.GET(get(`/api/orders/${placed.order_id}`, a), params({ id: placed.order_id }))).json()).order_id).toBe(placed.order_id);
  expect((await order.GET(get("/api/orders/ord_nope", a), params({ id: "ord_nope" }))).status).toBe(404);
  const list = await (await orders.GET(get("/api/orders?limit=5", a))).json();
  expect(list.orders.map((o: { order_id: string }) => o.order_id)).toEqual([placed.order_id]);

  const cancelled = await cancel.POST(new Request(`http://t/api/orders/${placed.order_id}/cancel`, { method: "POST", headers: a }), params({ id: placed.order_id }));
  expect((await cancelled.json()).status).toBe("CANCELLED");
  expect((await cancel.POST(post("/api/orders/x/cancel", {}, a), params({ id: placed.order_id }))).status).toBe(409);

  // The order took the cart; an empty cart has nothing to preview.
  expect((await ordersPreview.POST(post("/api/orders/preview", {}, a))).status).toBe(422);
  await cartItems.POST(post("/api/cart/items", { dish_id: "D0001" }, a));
  expect((await (await cart.DELETE(new Request("http://t/api/cart", { method: "DELETE", headers: a }))).json()).items).toEqual([]);
});

test("restaurants and menus", async () => {
  const { token } = await createEvalUser({ diet: "nonveg", city: "Bengaluru" });
  const a = { authorization: `Bearer ${token}` };
  const found = await (await restaurants.GET(get("/api/restaurants?query=biryani&limit=2&include_blocked=false", a))).json();
  expect(found.count).toBeGreaterThan(0);
  expect(found.restaurants.length).toBeLessThanOrEqual(2);
  const veg = await (await restaurants.GET(get("/api/restaurants?veg_only=true&max_price=200&city=Mumbai", a))).json();
  expect(veg.city).toBe("Mumbai");
  for (const r of veg.restaurants) for (const d of r.matching_dishes) expect(d).toMatchObject({ veg_type: "veg" });
  for (const r of veg.restaurants) for (const d of r.matching_dishes) expect(d.price).toBeLessThanOrEqual(200);
  expect((await restaurants.GET(get("/api/restaurants?max_price=cheap", a))).status).toBe(422);
  expect((await restaurants.GET(get("/api/restaurants?veg_only=yes", a))).status).toBe(422);

  expect((await (await menu.GET(get("/api/restaurants/R001/menu", a), params({ id: "R001" }))).json()).dishes).toHaveLength(25);
  expect((await menu.GET(get("/api/restaurants/R999/menu", a), params({ id: "R999" }))).status).toBe(404);
  expect((await restaurants.GET(get("/api/restaurants"))).status).toBe(401);

  // The count of dishes hidden by the user's diet comes through REST too.
  const vegUser = await createEvalUser({ diet: "veg", city: "Bengaluru" });
  const hidden = await (await restaurants.GET(get("/api/restaurants?query=chicken", { authorization: `Bearer ${vegUser.token}` }))).json();
  expect(hidden.count).toBe(0);
  expect(hidden.hidden_dish_count).toBeGreaterThan(0);
});

test("signup and login set the session cookie, which the routes accept, and logout revokes it", async () => {
  const res = await signup.POST(post("/api/auth/signup", { email: "c@x.com", password: "password1", name: "C", diet: "veg", allergens: [], city: "Pune" }));
  expect(res.status).toBe(200);
  expect((await res.json()).city).toBe("Pune");
  const cookie = res.headers.get("set-cookie")!;
  expect(cookie).toMatch(/^twiggy_session=twg_[\w-]+; /);
  for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=2592000"]) expect(cookie).toContain(attribute);
  const session = { cookie: `theme=dark; ${cookie.split(";")[0]}` };
  expect((await (await me.GET(get("/api/me", session))).json()).city).toBe("Pune");

  // Logout needs no body; it revokes the token and clears the cookie.
  const out = await logout.POST(new Request("http://t/api/auth/logout", { method: "POST", headers: session }));
  expect(out.status).toBe(200);
  expect(out.headers.get("set-cookie")).toMatch(/^twiggy_session=; .*Max-Age=0/);
  expect((await me.GET(get("/api/me", session))).status).toBe(401);

  const back = await login.POST(post("/api/auth/login", { email: "C@x.com", password: "password1" }));
  expect(back.headers.get("set-cookie")).toMatch(/^twiggy_session=twg_/);
  const wrong = await login.POST(post("/api/auth/login", { email: "c@x.com", password: "nope-nope" }));
  expect(wrong.status).toBe(401);
  expect((await wrong.json()).error.code).toBe("INVALID_CREDENTIALS");
  expect((await signup.POST(post("/api/auth/signup", { email: "c@x.com", password: "password1", name: "D", diet: "veg", allergens: [], city: "Pune" }))).status).toBe(409);
});

test("profile and API tokens: any token reads them, only a signed-in session changes them", async () => {
  const res = await signup.POST(post("/api/auth/signup", { email: "p@x.com", password: "password1", name: "P", diet: "veg", allergens: [], city: "Pune" }));
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const session = { cookie };
  const changed = await (await me.PATCH(send("PATCH", "/api/me", { default_budget: 800, address_line: null }, session))).json();
  expect(changed).toMatchObject({ default_budget: 800, address_line: "Pune city centre", diet: "veg" });
  expect((await me.PATCH(send("PATCH", "/api/me", { allergens: "peanut" }, session))).status).toBe(422);
  // The session token works as a bearer token too: it is the kind of token that counts, not where it is sent.
  const sessionBearer = { authorization: `Bearer ${cookie.slice("twiggy_session=".length)}` };
  expect((await me.PATCH(send("PATCH", "/api/me", { default_budget: 900 }, sessionBearer))).status).toBe(200);

  const made = await (await tokens.POST(post("/api/tokens", { label: "cursor" }, session))).json();
  expect(made.token).toMatch(/^twg_/);
  const own = { authorization: `Bearer ${made.token}` };
  // An API token reads the profile and the token list ...
  expect((await me.GET(get("/api/me", own))).status).toBe(200);
  const listed = await (await tokens.GET(get("/api/tokens", own))).json();
  // The token value is shown once, when it is made, and never in the list.
  expect(listed.tokens.find((t: { id: string }) => t.id === made.id)).toMatchObject({ label: "cursor" });
  expect(JSON.stringify(listed)).not.toContain(made.token);

  // ... but neither it nor an eval token can change the profile, make a token or revoke one.
  const evalUser = await createEvalUser({ diet: "nonveg", city: "Pune" });
  for (const auth of [own, { authorization: `Bearer ${evalUser.token}` }]) {
    const refused = [
      await me.PATCH(send("PATCH", "/api/me", { allergens: [] }, auth)),
      await tokens.POST(post("/api/tokens", { label: "more" }, auth)),
      await tokenById.DELETE(new Request(`http://t/api/tokens/${made.id}`, { method: "DELETE", headers: auth }), params({ id: made.id })),
    ];
    for (const r of refused) {
      expect(r.status).toBe(401);
      expect((await r.json()).error).toMatchObject({ code: "UNAUTHORIZED", message: expect.stringMatching(/signed-in session/) });
    }
  }
  // The refused calls changed nothing; the session revokes the token.
  expect((await (await me.GET(get("/api/me", own))).json()).default_budget).toBe(900);
  expect((await tokenById.DELETE(new Request(`http://t/api/tokens/${made.id}`, { method: "DELETE", headers: session }), params({ id: made.id }))).status).toBe(200);
  expect((await me.GET(get("/api/me", own))).status).toBe(401);
});

test("bodies: empty means {}, anything that is not a JSON object is INVALID_INPUT", async () => {
  for (const body of ["[]", '"veg"', "42", "null", "{"]) {
    const res = await evalToken.POST(new Request("http://t/api/eval/token", { method: "POST", headers: { "content-type": "application/json" }, body }));
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("INVALID_INPUT");
  }
  // An empty body is {}, so the eval token route reports the missing diet rather than a parse error.
  const empty = await (await evalToken.POST(new Request("http://t/api/eval/token", { method: "POST" }))).json();
  expect(empty.error).toMatchObject({ code: "INVALID_INPUT", message: expect.stringMatching(/diet/i) });
});

test("rate limits count per client IP, the first x-forwarded-for entry", async () => {
  // Hold the clock inside one minute, so the 21 calls cannot straddle two rate-limit windows.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T10:00:05Z"));
  try {
    const from = { "x-forwarded-for": "203.0.113.7, 10.0.0.1" };
    for (let i = 0; i < 20; i++) expect((await login.POST(post("/api/auth/login", { email: "nobody@x.com", password: "password1" }, from))).status).toBe(401);
    const limited = await login.POST(post("/api/auth/login", { email: "nobody@x.com", password: "password1" }, from));
    expect(limited.status).toBe(429);
    expect((await limited.json()).error.code).toBe("RATE_LIMITED");
    const [row] = await sql`select key, count from rate_limits`;
    expect(row).toMatchObject({ key: "auth:203.0.113.7", count: 21 });
    // Another address is unaffected; with no header the key is "local".
    expect((await login.POST(post("/api/auth/login", { email: "nobody@x.com", password: "password1" }))).status).toBe(401);
    expect((await sql`select key from rate_limits where key = 'auth:local'`).length).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

test("every error code has a status, and an unexpected error is a 503 with no internal detail", async () => {
  expect(Object.keys(STATUS_FOR)).toHaveLength(23);
  expect(STATUS_FOR).toMatchObject({ CONFIRMATION_EXPIRED: 410, RECONFIRMATION_REQUIRED: 428, TEMPORARILY_UNAVAILABLE: 503, ORDER_NOT_FOUND: 404 });

  const { token } = await createEvalUser({ diet: "veg", city: "Pune" });
  const real = sql;
  // Nothing listens on port 9, so the token lookup fails to connect, as when the database is unreachable.
  const dead = postgres("postgres://postgres:postgres@127.0.0.1:9/postgres", { prepare: false, max: 1, connect_timeout: 5 });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  __setSqlForTests(dead);
  try {
    for (const res of [
      await cart.GET(get("/api/cart", { authorization: `Bearer ${token}` })),
      await mcp.POST(post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream" })),
    ]) {
      expect(res.status).toBe(503);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({
        error: { code: "TEMPORARILY_UNAVAILABLE", message: "Twiggy is temporarily unavailable. Try again in a moment." },
      });
      expect(text).not.toMatch(/ECONNREFUSED/);
    }
    expect(logged).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ code: "ECONNREFUSED" }));
  } finally {
    __setSqlForTests(real);
    logged.mockRestore();
    await dead.end({ timeout: 0 });
  }
});
