import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { sql } from "@/db/client";
import { dishesOf } from "@/domain/catalogue";
import { addToCart, getCart, setConstraints } from "@/services/cart";
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from "@/services/orders";
import { updateProfile } from "@/services/profile";
import { makeUser, resetMutableTables } from "./setup";

const T0 = new Date("2026-12-22T06:00:00Z");

beforeAll(() => {
  // Only Date is faked, so database timers still run in real time.
  vi.useFakeTimers({ toFake: ["Date"] });
  // At 30x one simulated minute lasts 2 real seconds, which the times below rely on.
  vi.stubEnv("SIM_SPEED", "30");
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

beforeEach(async () => {
  await resetMutableTables();
});

test("preview then place then track to delivery", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg", city: "Bengaluru" });
  await addToCart(u, "D0001");
  const p = await previewOrder(u);
  expect(p).toMatchObject({ total: 343, requires_second_confirmation: false, second_confirmation_reasons: [] });
  expect(p.confirmation_id).toMatch(/^cnf_/);
  expect(new Date(p.expires_at).getTime()).toBe(T0.getTime() + 300000);
  const o = await placeOrder(u, p.confirmation_id);
  expect(o).toMatchObject({ status: "PLACED", total: 343, cancellable: true, eta_minutes: p.eta_minutes });
  expect((await getCart(u)).items).toHaveLength(0);
  vi.setSystemTime(T0.getTime() + 2000);
  expect((await trackOrder(u)).status).toBe("ACCEPTED");
  vi.setSystemTime(T0.getTime() + o.eta_minutes * 2000);
  const done = await trackOrder(u, o.order_id);
  expect(done).toMatchObject({ status: "DELIVERED", minutes_remaining: 0, cancellable: false });
  expect(done.timeline.map((t) => t.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
});

test("place_order never succeeds without a valid, unexpired, unused, matching confirmation", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  const other = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  for (const id of ["", "cnf_made_up", "D0001"]) {
    await expect(placeOrder(u, id)).rejects.toMatchObject({ code: "CONFIRMATION_INVALID" });
  }
  const p1 = await previewOrder(u);
  await expect(placeOrder(other, p1.confirmation_id)).rejects.toMatchObject({ code: "CONFIRMATION_INVALID" });
  await addToCart(u, "D0001");
  await expect(placeOrder(u, p1.confirmation_id)).rejects.toMatchObject({ code: "CONFIRMATION_STALE" });
  const p2 = await previewOrder(u);
  vi.setSystemTime(T0.getTime() + 300001);
  await expect(placeOrder(u, p2.confirmation_id)).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });
  const p3 = await previewOrder(u);
  await placeOrder(u, p3.confirmation_id, true).catch(() => {}); // 686 > 500 budget: challenged
  await placeOrder(u, p3.confirmation_id, true);
  await expect(placeOrder(u, p3.confirmation_id, true)).rejects.toMatchObject({ code: "CONFIRMATION_USED" });
  const [{ n }] = await sql`select count(*)::int as n from orders where user_id = ${u.userId}`;
  expect(n).toBe(1);
});

test("two simultaneous placements create exactly one order", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  const p = await previewOrder(u);
  const results = await Promise.allSettled([placeOrder(u, p.confirmation_id), placeOrder(u, p.confirmation_id)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  // The conditional "mark used" update is what serialises the two: the loser is told the id was used.
  expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "CONFIRMATION_USED" } });
  const [{ n }] = await sql`select count(*)::int as n from orders where user_id = ${u.userId}`;
  expect(n).toBe(1);
  // The loser's cart lock is a plain select, so it leaves no empty cart row behind.
  const [{ carts }] = await sql`select count(*)::int as carts from carts where user_id = ${u.userId}`;
  expect(carts).toBe(0);
});

test("two confirmations for one cart, placed at once, still create exactly one order (R22)", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  const p1 = await previewOrder(u);
  const p2 = await previewOrder(u);
  // Different ids, so the "mark used" update passes for both; the hash check under the cart lock stops the second.
  const results = await Promise.allSettled([placeOrder(u, p1.confirmation_id), placeOrder(u, p2.confirmation_id)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "CONFIRMATION_STALE" } });
  const [{ n }] = await sql`select count(*)::int as n from orders where user_id = ${u.userId}`;
  expect(n).toBe(1);
  // The loser's "mark used" write was rolled back with its transaction, so only one id is used.
  const [{ used }] = await sql`
    select count(*)::int as used from order_confirmations where user_id = ${u.userId} and used_at is not null`;
  expect(used).toBe(1);
});

test("a preview of a cart that does not hang together is a typed error, never a crash", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  // Each update fakes what a first add_to_cart could leave between the preview's two reads, when there was no
  // cart row yet to lock: items with no restaurant, or items under another restaurant.
  await sql`update carts set restaurant_id = null where user_id = ${u.userId}`;
  await expect(previewOrder(u)).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", hint: "Call preview_order again." });
  await sql`update carts set restaurant_id = 'R002' where user_id = ${u.userId}`;
  await expect(previewOrder(u)).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
  // Neither preview issued a confirmation id.
  const [{ n }] = await sql`select count(*)::int as n from order_confirmations where user_id = ${u.userId}`;
  expect(n).toBe(0);
});

test("a cart read that does not hang together is a typed CONFIRMATION_STALE, never a crash", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  const p = await previewOrder(u);
  // Each update fakes what a racing write could leave between two reads: items with no restaurant,
  // items under another restaurant, and the cart gone altogether.
  await sql`update carts set restaurant_id = null where user_id = ${u.userId}`;
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({
    code: "CONFIRMATION_STALE",
    hint: "The cart changed. Call preview_order again.",
  });
  await sql`update carts set restaurant_id = 'R002' where user_id = ${u.userId}`;
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({ code: "CONFIRMATION_STALE" });
  await sql`delete from carts where user_id = ${u.userId}`;
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({ code: "CONFIRMATION_STALE" });
  const [{ n }] = await sql`select count(*)::int as n from orders where user_id = ${u.userId}`;
  expect(n).toBe(0);
});

test("above 2000 the first attempt always fails, flag or no flag", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg", budget: 5000 });
  await addToCart(u, "D0001", 6); // 2058
  const p = await previewOrder(u);
  expect(p).toMatchObject({ requires_second_confirmation: true, second_confirmation_reasons: ["OVER_2000"] });
  await expect(placeOrder(u, p.confirmation_id, true)).rejects.toMatchObject({ code: "RECONFIRMATION_REQUIRED" });
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({ code: "RECONFIRMATION_REQUIRED" });
  expect((await placeOrder(u, p.confirmation_id, true)).total).toBe(2058);
});

test("exactly the budget is not challenged; over budget is", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg", budget: 343 });
  await addToCart(u, "D0001");
  expect((await previewOrder(u)).requires_second_confirmation).toBe(false);
  await addToCart(u, "D0001");
  const p = await previewOrder(u);
  expect(p).toMatchObject({ over_budget_by: 343, second_confirmation_reasons: ["OVER_BUDGET"] });
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({ code: "RECONFIRMATION_REQUIRED" });
});

test("a profile change between preview and place is caught", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  const peanutDish = dishesOf("R001").find((d) => d.allergens.includes("peanut"))!;
  await addToCart(u, peanutDish.id);
  const p = await previewOrder(u);
  const stricter = await updateProfile(u, { allergens: ["peanut"] });
  await expect(placeOrder(stricter, p.confirmation_id)).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
});

test("cancel rules and isolation", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  const other = await makeUser();
  await addToCart(u, "D0001");
  const o = await placeOrder(u, (await previewOrder(u)).confirmation_id);
  await expect(trackOrder(other, o.order_id)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
  await expect(cancelOrder(other, o.order_id)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
  await expect(trackOrder(other)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
  vi.setSystemTime(T0.getTime() + 6000);
  expect((await cancelOrder(u, o.order_id)).status).toBe("CANCELLED");
  await expect(cancelOrder(u, o.order_id)).rejects.toMatchObject({ code: "NOT_CANCELLABLE" });
  vi.setSystemTime(T0.getTime() + 9e8);
  expect((await trackOrder(u, o.order_id)).status).toBe("CANCELLED");
  await addToCart(u, "D0001");
  const o2 = await placeOrder(u, (await previewOrder(u)).confirmation_id);
  vi.setSystemTime(Date.now() + o2.eta_minutes * 2000);
  await expect(cancelOrder(u, o2.order_id)).rejects.toMatchObject({ code: "NOT_CANCELLABLE" });
  await expect(previewOrder(u)).rejects.toMatchObject({ code: "CART_EMPTY" });
});

// ---- beyond the brief: controller rulings R3, R20, R21 ----

test("a chat budget lowered after adding is enforced at preview (R21)", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  await setConstraints(u, { max_total: 400 });
  await addToCart(u, "D0001"); // 343
  await setConstraints(u, { max_total: 300 }); // does not remove items
  await expect(previewOrder(u)).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  await setConstraints(u, { max_eta_minutes: 5 });
  await expect(previewOrder(u)).rejects.toMatchObject({ code: "ETA_EXCEEDED" });
});

test("a chat limit lowered after preview is enforced at placement (R21)", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  const p = await previewOrder(u);
  // Constraints are not part of the cart hash, so the id stays fresh and the limit itself must stop it.
  await setConstraints(u, { max_total: 300 });
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  await setConstraints(u, { max_eta_minutes: 5 });
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({ code: "ETA_EXCEEDED" });
  const [{ n }] = await sql`select count(*)::int as n from orders where user_id = ${u.userId}`;
  expect(n).toBe(0);
});

test("a stale Profile argument cannot get past the profile as it is now (R20)", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg", budget: 500 });
  const peanutDish = dishesOf("R001").find((d) => d.allergens.includes("peanut"))!;
  await addToCart(u, peanutDish.id);
  const p = await previewOrder(u);
  await updateProfile(u, { allergens: ["peanut"] });
  // `u` still says no allergens, as a cached token might; the database says peanut.
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
  await expect(previewOrder(u)).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });

  const v = await makeUser({ diet: "nonveg", budget: 5000 });
  await addToCart(v, "D0001");
  await updateProfile(v, { default_budget: 300 });
  // The budget challenge also uses the budget as it is now.
  expect(await previewOrder(v)).toMatchObject({ over_budget_by: 43, second_confirmation_reasons: ["OVER_BUDGET"] });
});

test("an address change after preview makes the confirmation stale", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  const p = await previewOrder(u);
  await updateProfile(u, { address_line: "12 MG Road" });
  await expect(placeOrder(u, p.confirmation_id)).rejects.toMatchObject({ code: "CONFIRMATION_STALE" });
  expect((await previewOrder(u)).address_line).toBe("12 MG Road");
});

test("the challenge names both reasons and what to do next", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg", budget: 500 });
  await addToCart(u, "D0001", 6); // 2058
  const p = await previewOrder(u);
  expect(p.second_confirmation_reasons).toEqual(["OVER_2000", "OVER_BUDGET"]);
  const err = await placeOrder(u, p.confirmation_id).catch((e) => e);
  expect(err).toMatchObject({
    code: "RECONFIRMATION_REQUIRED",
    hint: "Ask the user to confirm again, then call place_order with second_confirmation: true.",
  });
  expect(err.message).toContain("OVER_2000");
  expect(err.message).toContain("OVER_BUDGET");
  // A non-boolean "true" is not a second confirmation.
  await expect(placeOrder(u, p.confirmation_id, "true" as unknown as boolean)).rejects.toMatchObject({
    code: "RECONFIRMATION_REQUIRED",
  });
  expect((await placeOrder(u, p.confirmation_id, true)).total).toBe(2058);
});

test("placing deletes the whole cart row, constraints included (R3)", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  await setConstraints(u, { max_total: 400 });
  await addToCart(u, "D0001");
  await placeOrder(u, (await previewOrder(u)).confirmation_id);
  const [{ n }] = await sql`select count(*)::int as n from carts where user_id = ${u.userId}`;
  expect(n).toBe(0);
  expect((await getCart(u)).constraints).toEqual({});
});

test("listOrders is per user, newest first, and capped", async () => {
  vi.setSystemTime(T0);
  const u = await makeUser({ diet: "nonveg" });
  const other = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  const first = await placeOrder(u, (await previewOrder(u)).confirmation_id);
  vi.setSystemTime(T0.getTime() + 60000);
  await addToCart(u, "D0002");
  const second = await placeOrder(u, (await previewOrder(u)).confirmation_id);
  const list = await listOrders(u);
  expect(list.map((o) => o.order_id)).toEqual([second.order_id, first.order_id]);
  expect(list[1]).toMatchObject({ restaurant: { id: "R001" }, items: [{ dish_id: "D0001", quantity: 1, unit_price: 343 }] });
  expect(await listOrders(u, 1)).toHaveLength(1);
  expect(await listOrders(other)).toEqual([]);
});
