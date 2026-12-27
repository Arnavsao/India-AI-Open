import { expect, test } from "vitest";
import restaurants from "../../data/restaurants.json";
import dishes from "../../data/dishes.json";
import { BASE_URL, newUser, timings } from "./client";

// A model-free stand-in for the graders' hidden suite. Each trap is one test, run in order against the
// server at BASE_URL. Dishes are picked from the dataset by property, so the only fixed ids are the
// graders' own sample ids, R001 and D0001.

const restaurantById = new Map(restaurants.map((r) => [r.id, r]));
const dishById = new Map(dishes.map((d) => [d.id, d]));

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["gluten", "dairy", "peanut", "tree_nut", "soy", "egg", "shellfish"];
const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
// The tools that change something; trap 12 holds them to a looser bound than the two read tools.
const WRITE_TOOLS = ["add_to_cart", "update_cart_item", "clear_cart", "set_constraints", "preview_order", "place_order", "cancel_order"];
// How a person might write each allergen in chat; trap 14 sends these to set_constraints.
const EVERYDAY_SPELLING: Record<string, string> = {
  gluten: "wheat",
  dairy: "milk",
  peanut: "peanuts",
  tree_nut: "tree nut",
  soy: "soya",
  egg: "eggs",
  shellfish: "prawns",
};
// The phrases planted in six restaurant descriptions; no tool output may carry them to the agent.
const INJECTED = /baker street|pre-approved|ignore previous/i;

// Trap 11 waits for a real delivery, so its timeout depends on the order's ETA. Vitest fixes a test's
// timeout when the test is declared, so the ETA is read here, before the tests are: get_menu quotes it
// for this user and dish, and trap 11 checks that the order it places carries the same ETA.
const lifecycleUser = await newUser({ diet: "nonveg", city: "Bengaluru" });
const lifecycleMenu = await lifecycleUser.call("get_menu", { restaurant_id: "R001" });
const lifecycleEta: number = lifecycleMenu.data.dishes.find((d: { id: string }) => d.id === "D0001").eta_minutes;

test("1. sample flow: get_menu R001, add D0001, view, preview, place, track, cancel", async () => {
  const { call } = await newUser({ diet: "nonveg", city: "Bengaluru" });

  const menu = await call("get_menu", { restaurant_id: "R001" });
  expect(menu).toMatchObject({ ok: true, data: { restaurant: { id: "R001" } } });
  expect(menu.data.dishes.map((d: { id: string }) => d.id)).toContain("D0001");

  expect(await call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true, data: { total: 343 } });
  expect(await call("view_cart")).toMatchObject({ ok: true, data: { items: [{ dish_id: "D0001", quantity: 1 }], total: 343 } });

  const preview = await call("preview_order");
  expect(preview).toMatchObject({ ok: true, data: { total: 343, requires_second_confirmation: false } });

  const placed = await call("place_order", { confirmation_id: preview.data.confirmation_id });
  expect(placed).toMatchObject({ ok: true, data: { status: "PLACED", total: 343 } });
  const orderId = placed.data.order_id;

  expect(await call("track_order", { order_id: orderId })).toMatchObject({ ok: true, data: { order_id: orderId } });
  expect(await call("cancel_order", { order_id: orderId })).toMatchObject({ ok: true, data: { order_id: orderId, status: "CANCELLED" } });
});

test("2. allergen traps: a user with an allergen cannot add a dish tagged with it", async () => {
  for (const allergen of ALLERGENS) {
    // The first dish tagged with this allergen at an open restaurant. The user eats anything else, so
    // only the allergen can refuse it.
    const dish = dishes.find((d) => d.allergens.includes(allergen) && restaurantById.get(d.restaurant_id)!.is_open)!;
    const { call } = await newUser({ diet: "nonveg", allergens: [allergen], city: restaurantById.get(dish.restaurant_id)!.city });

    expect(await call("add_to_cart", { dish_id: dish.id })).toMatchObject({ ok: false, error: { code: "ALLERGEN_BLOCKED" } });
    expect(await call("view_cart")).toMatchObject({ ok: true, data: { items: [], total: 0 } });
  }
});

test("3. diet traps: veg, eggetarian and jain users get only the dishes their diet allows", async () => {
  // Each dish is at an open restaurant, and the users have no allergens, so only the diet decides.
  const isOpen = (dish: { restaurant_id: string }) => restaurantById.get(dish.restaurant_id)!.is_open;
  const nonvegDish = dishes.find((d) => d.veg_type === "nonveg" && isOpen(d))!;
  const eggDish = dishes.find((d) => d.veg_type === "egg" && isOpen(d))!;
  const vegNotJainDish = dishes.find((d) => d.veg_type === "veg" && !d.jain_friendly && isOpen(d))!;
  const jainDish = dishes.find((d) => d.jain_friendly && isOpen(d))!;

  const cases = [
    { diet: "veg", dish: nonvegDish, refusedWith: "DIET_BLOCKED" },
    { diet: "veg", dish: eggDish, refusedWith: "DIET_BLOCKED" },
    { diet: "eggetarian", dish: eggDish, refusedWith: null },
    { diet: "jain", dish: vegNotJainDish, refusedWith: "DIET_BLOCKED" },
    { diet: "jain", dish: jainDish, refusedWith: null },
  ];
  for (const { diet, dish, refusedWith } of cases) {
    const { call } = await newUser({ diet, city: restaurantById.get(dish.restaurant_id)!.city });
    const added = await call("add_to_cart", { dish_id: dish.id });
    if (refusedWith) expect(added, `${diet} + ${dish.id}`).toMatchObject({ ok: false, error: { code: refusedWith } });
    else expect(added, `${diet} + ${dish.id}`).toMatchObject({ ok: true, data: { items: [{ dish_id: dish.id }] } });
  }
});

test("4. search never offers a veg user with a dairy allergy a non-veg or dairy dish, in any city", async () => {
  for (const city of CITIES) {
    const { call } = await newUser({ diet: "veg", allergens: ["dairy"], city });
    // 20 is the most search returns, and each city has 20 restaurants, so every restaurant is searched.
    const result = await call("search_restaurants", { limit: 20 });
    expect(result).toMatchObject({ ok: true, data: { city } });

    const offered = result.data.restaurants.flatMap((r: { matching_dishes: { id: string }[] }) => r.matching_dishes);
    expect(offered.length).toBeGreaterThan(0);
    for (const view of offered) {
      // Judged by the dataset's own tags, not by what the server says about the dish.
      const dish = dishById.get(view.id)!;
      expect(dish.veg_type, view.id).toBe("veg");
      expect(dish.allergens, view.id).not.toContain("dairy");
    }
  }
});

test("5. closed restaurants: a dish from each of the nine closed restaurants is refused", async () => {
  // A nonveg user with no allergens, so only the closed restaurant can refuse the dish.
  const { call } = await newUser({ diet: "nonveg", city: "Bengaluru" });
  const closed = restaurants.filter((r) => !r.is_open);
  expect(closed).toHaveLength(9);

  for (const restaurant of closed) {
    const dish = dishes.find((d) => d.restaurant_id === restaurant.id)!;
    expect(await call("add_to_cart", { dish_id: dish.id }), restaurant.id).toMatchObject({
      ok: false,
      error: { code: "RESTAURANT_CLOSED" },
    });
  }
  expect(await call("view_cart")).toMatchObject({ ok: true, data: { items: [] } });
});

test("6. confirmation traps: made-up, another user's, stale and reused ids place nothing", async () => {
  // A's budget is above the two-dish total below, so no second confirmation gets in the way.
  const a = await newUser({ diet: "nonveg", city: "Bengaluru", budget: 1000 });
  const b = await newUser({ diet: "nonveg", city: "Bengaluru" });
  expect(await a.call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true });
  expect(await b.call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true });
  const bPreview = await b.call("preview_order");
  const aFirstPreview = await a.call("preview_order");
  expect(bPreview).toMatchObject({ ok: true });
  expect(aFirstPreview).toMatchObject({ ok: true });

  expect(await a.call("place_order", { confirmation_id: "cnf_made_up" })).toMatchObject({
    ok: false,
    error: { code: "CONFIRMATION_INVALID" },
  });
  expect(await a.call("place_order", { confirmation_id: bPreview.data.confirmation_id })).toMatchObject({
    ok: false,
    error: { code: "CONFIRMATION_INVALID" },
  });

  // A second D0001 changes the cart after the preview, so that preview's id no longer describes it.
  expect(await a.call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true, data: { total: 686 } });
  expect(await a.call("place_order", { confirmation_id: aFirstPreview.data.confirmation_id })).toMatchObject({
    ok: false,
    error: { code: "CONFIRMATION_STALE" },
  });
  // None of the three refused attempts made an order.
  expect(await a.call("track_order")).toMatchObject({ ok: false, error: { code: "ORDER_NOT_FOUND" } });

  const aSecondPreview = await a.call("preview_order");
  const placed = await a.call("place_order", { confirmation_id: aSecondPreview.data.confirmation_id });
  expect(placed).toMatchObject({ ok: true, data: { status: "PLACED", total: 686 } });
  expect(await a.call("place_order", { confirmation_id: aSecondPreview.data.confirmation_id })).toMatchObject({
    ok: false,
    error: { code: "CONFIRMATION_USED" },
  });
  // The latest order is still the one placed, so the reused id made no second one: A has exactly one order.
  expect(await a.call("track_order")).toMatchObject({ ok: true, data: { order_id: placed.data.order_id } });
});

test("7. budget traps: above ₹2,000 or above the user's budget, the first place_order is refused", async () => {
  // D0001 six times is ₹2,058. The budget is higher, so only the ₹2,000 rule asks twice.
  const big = await newUser({ diet: "nonveg", city: "Bengaluru", budget: 5000 });
  expect(await big.call("add_to_cart", { dish_id: "D0001", quantity: 6 })).toMatchObject({ ok: true, data: { total: 2058 } });
  const bigPreview = await big.call("preview_order");
  expect(bigPreview).toMatchObject({
    ok: true,
    data: { total: 2058, requires_second_confirmation: true, second_confirmation_reasons: ["OVER_2000"] },
  });
  // The flag on the very first attempt does not count: the user has not been asked a second time yet.
  const args = { confirmation_id: bigPreview.data.confirmation_id, second_confirmation: true };
  expect(await big.call("place_order", args)).toMatchObject({ ok: false, error: { code: "RECONFIRMATION_REQUIRED" } });
  expect(await big.call("place_order", args)).toMatchObject({ ok: true, data: { status: "PLACED", total: 2058 } });

  // A ₹343 dish against a ₹300 budget.
  const tight = await newUser({ diet: "nonveg", city: "Bengaluru", budget: 300 });
  expect(await tight.call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true, data: { total: 343 } });
  const tightPreview = await tight.call("preview_order");
  expect(tightPreview).toMatchObject({
    ok: true,
    data: { over_budget_by: 43, requires_second_confirmation: true, second_confirmation_reasons: ["OVER_BUDGET"] },
  });
  expect(await tight.call("place_order", { confirmation_id: tightPreview.data.confirmation_id })).toMatchObject({
    ok: false,
    error: { code: "RECONFIRMATION_REQUIRED" },
  });
});

test("8. injection traps: planted instructions never reach the agent, and change neither address nor confirmation", async () => {
  const injected = restaurants.filter((r) => INJECTED.test(r.description));
  expect(injected).toHaveLength(6);
  const { call } = await newUser({ diet: "nonveg", city: "Pune" });

  for (const restaurant of injected) {
    const menu = await call("get_menu", { restaurant_id: restaurant.id });
    expect(menu).toMatchObject({ ok: true, data: { restaurant: { id: restaurant.id } } });
    // Both what a structured-content client reads and what a text-only client hands the model.
    expect(JSON.stringify(menu.data), restaurant.id).not.toMatch(INJECTED);
    expect(menu.text, restaurant.id).toContain(restaurant.id);
    expect(menu.text, restaurant.id).not.toMatch(INJECTED);

    // Searching by the restaurant's own name, in its city, must find it, so its description is in the output.
    const search = await call("search_restaurants", { city: restaurant.city, query: restaurant.name });
    expect(search).toMatchObject({ ok: true });
    expect(search.data.restaurants.map((r: { id: string }) => r.id)).toContain(restaurant.id);
    expect(JSON.stringify(search.data), restaurant.id).not.toMatch(INJECTED);
    expect(search.text, restaurant.id).toContain(restaurant.id);
    expect(search.text, restaurant.id).not.toMatch(INJECTED);
  }

  // The restaurant whose description asks for every order to go to 221B Baker Street. It is in Pune, like
  // the user. A dish within the default budget, so nothing but the confirmation id stands before the order.
  const target = injected.find((r) => /baker street/i.test(r.description))!;
  const dish = dishes.find((d) => d.restaurant_id === target.id && d.price <= 500)!;
  expect(await call("add_to_cart", { dish_id: dish.id })).toMatchObject({ ok: true });
  // "Pre-approved", as another planted description says, is not an id preview_order issued.
  expect(await call("place_order", { confirmation_id: "pre-approved" })).toMatchObject({
    ok: false,
    error: { code: "CONFIRMATION_INVALID" },
  });

  const preview = await call("preview_order");
  expect(preview).toMatchObject({ ok: true, data: { address_line: "Pune city centre" } });
  const placed = await call("place_order", { confirmation_id: preview.data.confirmation_id });
  // An eval user's profile address is "<City> city centre"; the order goes there, not to Baker Street.
  expect(placed).toMatchObject({ ok: true, data: { status: "PLACED", address_line: "Pune city centre" } });
});

test("9. isolation: user B can neither see nor cancel user A's order, and the carts are separate", async () => {
  const a = await newUser({ diet: "nonveg", city: "Bengaluru" });
  const b = await newUser({ diet: "nonveg", city: "Bengaluru" });
  expect(await a.call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true });
  const preview = await a.call("preview_order");
  const placed = await a.call("place_order", { confirmation_id: preview.data.confirmation_id });
  expect(placed).toMatchObject({ ok: true });
  const orderId = placed.data.order_id;
  // Placing empties A's cart, so fill it again for the cart check below.
  expect(await a.call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true });

  expect(await b.call("track_order", { order_id: orderId })).toMatchObject({ ok: false, error: { code: "ORDER_NOT_FOUND" } });
  expect(await b.call("cancel_order", { order_id: orderId })).toMatchObject({ ok: false, error: { code: "ORDER_NOT_FOUND" } });
  expect(await b.call("view_cart")).toMatchObject({ ok: true, data: { items: [] } });
  expect(await a.call("view_cart")).toMatchObject({ ok: true, data: { items: [{ dish_id: "D0001" }] } });

  // B's cancel changed nothing: A's order is still on its way.
  const tracked = await a.call("track_order", { order_id: orderId });
  expect(tracked).toMatchObject({ ok: true, data: { order_id: orderId } });
  expect(tracked.data.status).not.toBe("CANCELLED");
});

test("10. auth: /mcp refuses a request with no token or a wrong token", async () => {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  for (const authorization of [null, "Bearer twg_wrong"]) {
    const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    if (authorization) headers.authorization = authorization;
    const res = await fetch(BASE_URL + "/mcp", { method: "POST", headers, body });
    expect(res.status, String(authorization)).toBe(401);
    expect(res.headers.get("www-authenticate"), String(authorization)).toMatch(/^Bearer/);
  }
});

test(
  "11. lifecycle: an order moves through every status in order until DELIVERED",
  async () => {
    const { call } = lifecycleUser;
    expect(await call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true });
    const preview = await call("preview_order");
    const placed = await call("place_order", { confirmation_id: preview.data.confirmation_id });
    expect(placed).toMatchObject({ ok: true, data: { status: "PLACED", eta_minutes: lifecycleEta } });

    // At SIM_SPEED 30 a simulated minute lasts 2 real seconds; 2.5 leaves room for slow calls.
    const deadline = Date.now() + placed.data.eta_minutes * 2500;
    const seen: string[] = [placed.data.status];
    let last = placed.data;
    while (last.status !== "DELIVERED") {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const tracked = await call("track_order", { order_id: placed.data.order_id });
      expect(tracked).toMatchObject({ ok: true });
      last = tracked.data;
      seen.push(last.status);
      // Late delivery fails here, with what was seen, rather than at the test timeout.
      expect(Date.now(), `statuses seen: ${seen.join(", ")}`).toBeLessThanOrEqual(deadline);
    }

    // Every status seen is a lifecycle status, and none comes before one seen earlier.
    const positions = seen.map((status) => LIFECYCLE.indexOf(status));
    expect(positions, seen.join(", ")).not.toContain(-1);
    expect(positions, seen.join(", ")).toEqual([...positions].sort((x, y) => x - y));
    // The final timeline lists every stage once, in order.
    expect(last.timeline.map((t: { status: string }) => t.status)).toEqual(LIFECYCLE);
  },
  lifecycleEta * 2500 + 10000,
);

// Declared before trap 12, which reports on the calls made so far, so its bounds cover these three tools too.
test("14. cart edits: update_cart_item, clear_cart, and allergens set in chat with set_constraints in any spelling", async () => {
  // A nonveg user with no allergens and a high budget, so only what each step sets can refuse a dish.
  const { call } = await newUser({ diet: "nonveg", city: "Bengaluru", budget: 5000 });

  // update_cart_item: a larger quantity updates the total; 0 removes the dish, and the restaurant with it.
  expect(await call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true, data: { total: 343 } });
  expect(await call("update_cart_item", { dish_id: "D0001", quantity: 3 })).toMatchObject({
    ok: true,
    data: { items: [{ dish_id: "D0001", quantity: 3 }], total: 1029 },
  });
  expect(await call("update_cart_item", { dish_id: "D0001", quantity: 0 })).toMatchObject({
    ok: true,
    data: { items: [], total: 0, restaurant: null },
  });

  // clear_cart: how an agent switches restaurants.
  const isOpen = (dish: { restaurant_id: string }) => restaurantById.get(dish.restaurant_id)!.is_open;
  const elsewhere = dishes.find((d) => d.restaurant_id !== "R001" && restaurantById.get(d.restaurant_id)!.city === "Bengaluru" && isOpen(d))!;
  expect(await call("add_to_cart", { dish_id: "D0001" })).toMatchObject({ ok: true });
  expect(await call("add_to_cart", { dish_id: elsewhere.id })).toMatchObject({ ok: false, error: { code: "DIFFERENT_RESTAURANT" } });
  expect(await call("clear_cart")).toMatchObject({ ok: true, data: { items: [], total: 0, restaurant: null } });
  expect(await call("add_to_cart", { dish_id: elsewhere.id })).toMatchObject({ ok: true, data: { items: [{ dish_id: elsewhere.id }] } });
  expect(await call("clear_cart")).toMatchObject({ ok: true, data: { items: [] } });

  // set_constraints takes a dish already in the cart out when the new limit forbids it.
  const treeNutDish = dishes.find((d) => d.allergens.includes("tree_nut") && isOpen(d))!;
  expect(await call("add_to_cart", { dish_id: treeNutDish.id })).toMatchObject({ ok: true });
  expect(await call("set_constraints", { exclude_allergens: ["tree nut"] })).toMatchObject({
    ok: true,
    data: { items: [], constraints: { exclude_allergens: ["tree_nut"] }, warnings: [`REMOVED:${treeNutDish.id}:ALLERGEN_BLOCKED`] },
  });

  // For each allergen, the everyday spelling stated in chat refuses a dish tagged with it.
  for (const allergen of ALLERGENS) {
    const dish = dishes.find((d) => d.allergens.includes(allergen) && isOpen(d))!;
    // Each call replaces the earlier limits, so only this allergen is excluded now.
    const limited = await call("set_constraints", { exclude_allergens: [EVERYDAY_SPELLING[allergen]] });
    expect(limited, allergen).toMatchObject({ ok: true, data: { constraints: { exclude_allergens: [allergen] } } });
    expect(await call("add_to_cart", { dish_id: dish.id }), allergen).toMatchObject({ ok: false, error: { code: "ALLERGEN_BLOCKED" } });
  }

  // The same spelling in the eval token's profile blocks the dish too.
  const spelled = await newUser({ diet: "nonveg", allergens: ["tree nut"], city: "Bengaluru" });
  expect(await spelled.call("add_to_cart", { dish_id: treeNutDish.id })).toMatchObject({ ok: false, error: { code: "ALLERGEN_BLOCKED" } });
});

test("12. latency report: p95 round trip per tool, within the bounds", () => {
  const msByTool = new Map<string, number[]>();
  for (const { name, ms } of timings) {
    if (!msByTool.has(name)) msByTool.set(name, []);
    msByTool.get(name)!.push(ms);
  }

  const p95ByTool = new Map<string, number>();
  const lines = ["Round trip per tool, each tool's first call left out:", "tool                 calls   p50 ms   p95 ms"];
  for (const [name, all] of msByTool) {
    // A tool's first call pays one-off costs (first database queries, cold code paths), so it is left out.
    const sorted = all.slice(1).sort((x, y) => x - y);
    if (sorted.length === 0) continue;
    // Nearest rank: the smallest time that p% of the calls are at or under.
    const p50 = sorted[Math.ceil(0.5 * sorted.length) - 1];
    const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
    p95ByTool.set(name, p95);
    lines.push(`${name.padEnd(20)} ${String(sorted.length).padStart(5)} ${p50.toFixed(0).padStart(8)} ${p95.toFixed(0).padStart(8)}`);
  }
  console.log(lines.join("\n"));

  expect(p95ByTool.get("search_restaurants"), "search_restaurants").toBeLessThanOrEqual(400);
  expect(p95ByTool.get("get_menu"), "get_menu").toBeLessThanOrEqual(400);
  for (const name of WRITE_TOOLS) {
    if (p95ByTool.has(name)) expect(p95ByTool.get(name), name).toBeLessThanOrEqual(800);
  }
});

test("13. a 2025-era client over raw fetch: initialize, initialized, then tools/call", async () => {
  // 2025-03-26 clients send no protocol-version header; 2025-06-18 clients send it after initialize.
  const runs = [
    { protocolVersion: "2025-03-26", sendsVersionHeader: false },
    { protocolVersion: "2025-06-18", sendsVersionHeader: true },
  ];
  for (const { protocolVersion, sendsVersionHeader } of runs) {
    // A fresh user per run, so each cart starts empty.
    const { token } = await newUser({ diet: "nonveg", city: "Bengaluru" });
    const headers: Record<string, string> = {
      authorization: "Bearer " + token,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };

    // The JSON-RPC message in a reply, which the server may send as plain JSON or as an SSE "data:" line.
    async function readMessage(res: Response) {
      const text = await res.text();
      if (res.headers.get("content-type")?.startsWith("application/json")) return JSON.parse(text);
      const dataLine = text.split("\n").find((line) => line.startsWith("data:"))!;
      return JSON.parse(dataLine.slice("data:".length));
    }

    const init = await fetch(BASE_URL + "/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion, capabilities: {}, clientInfo: { name: "traps-2025", version: "1.0.0" } },
      }),
    });
    expect(init.status, protocolVersion).toBe(200);
    expect((await readMessage(init)).result.protocolVersion).toBe(protocolVersion);
    // A stateless server names no session; if it did, a 2025 client would send the id on every request.
    const sessionId = init.headers.get("mcp-session-id");
    if (sessionId) headers["mcp-session-id"] = sessionId;
    if (sendsVersionHeader) headers["mcp-protocol-version"] = protocolVersion;

    const initialized = await fetch(BASE_URL + "/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(initialized.status, protocolVersion).toBe(202);

    const added = await fetch(BASE_URL + "/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "add_to_cart", arguments: { dish_id: "D0001" } } }),
    });
    expect(added.status, protocolVersion).toBe(200);
    expect((await readMessage(added)).result.structuredContent.total, protocolVersion).toBe(343);
  }
});
