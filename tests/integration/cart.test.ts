import { beforeEach, expect, test } from "vitest";
import { allDishes, dishesOf, getRestaurant } from "@/domain/catalogue";
import { travelMinutes } from "@/domain/eta";
import { CITY_CENTRES } from "@/domain/vocab";
import { addToCart, clearCart, getCart, setConstraints, updateCartItem } from "@/services/cart";
import { updateProfile } from "@/services/profile";
import { makeUser, resetMutableTables } from "./setup";

beforeEach(async () => {
  await resetMutableTables();
});

test("add, increment, view", async () => {
  const u = await makeUser({ city: "Bengaluru" });
  let c = await addToCart(u, "D0001");
  expect(c).toMatchObject({ total: 343, restaurant: { id: "R001" }, items: [{ dish_id: "D0001", quantity: 1 }] });
  c = await addToCart(u, "d0001", 2);
  expect(c.items[0].quantity).toBe(3);
  expect(c.total).toBe(1029);
  expect(c.eta_minutes).toBe(10 + travelMinutes(getRestaurant("R001")!, CITY_CENTRES.Bengaluru));
  expect(c).toMatchObject({ within_budget: false, over_budget_by: 529 });
  expect(await getCart(u)).toEqual(c);
});

test("guardrails block at add", async () => {
  const peanutDish = dishesOf("R001").find((d) => d.allergens.includes("peanut"))!;
  const nonveg = allDishes().find((d) => d.veg_type === "nonveg" && getRestaurant(d.restaurant_id)!.is_open)!;
  const allergic = await makeUser({ allergens: ["peanut"] });
  await expect(addToCart(allergic, peanutDish.id)).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
  const vegUser = await makeUser({ diet: "veg" });
  await expect(addToCart(vegUser, nonveg.id)).rejects.toMatchObject({ code: "DIET_BLOCKED" });
  // The same users that were refused must still have empty carts.
  for (const u of [allergic, vegUser]) {
    const c = await getCart(u);
    expect(c.items).toHaveLength(0);
    expect(c.restaurant).toBeNull();
  }
});

test("closed restaurant, second restaurant, bad ids and quantities", async () => {
  const u = await makeUser({ diet: "nonveg" });
  await expect(addToCart(u, dishesOf("R013")[0].id)).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
  await addToCart(u, "D0001");
  await expect(addToCart(u, dishesOf("R002")[0].id)).rejects.toMatchObject({ code: "DIFFERENT_RESTAURANT" });
  for (const id of ["D9999", "", "hello"]) {
    await expect(addToCart(u, id)).rejects.toMatchObject({ code: "DISH_NOT_FOUND" });
  }
  for (const q of [0, -1, 1.5, 51]) {
    await expect(addToCart(u, "D0001", q)).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
  }
  await addToCart(u, "D0001", 49);
  await expect(addToCart(u, "D0001", 1)).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
});

test("update, remove, clear", async () => {
  const u = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0001");
  expect((await updateCartItem(u, "D0001", 2)).total).toBe(686);
  const c = await updateCartItem(u, "D0001", 0);
  expect(c.items).toHaveLength(0);
  expect(c.restaurant).toBeNull();
  await expect(updateCartItem(u, "D0001", 1)).rejects.toMatchObject({ code: "DISH_NOT_FOUND" });
  await addToCart(u, "D0001");
  expect((await clearCart(u)).total).toBe(0);
});

test("constraints tighten and are hard limits", async () => {
  const u = await makeUser({ diet: "nonveg" });
  await setConstraints(u, { max_total: 400 });
  await addToCart(u, "D0001");
  await expect(addToCart(u, "D0001")).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  const peanutDish = dishesOf("R001").find((d) => d.allergens.includes("peanut"))!;
  await clearCart(u);
  await setConstraints(u, {});
  await addToCart(u, peanutDish.id);
  const c = await setConstraints(u, { exclude_allergens: ["peanuts"] });
  expect(c.items).toHaveLength(0);
  expect(c.warnings).toContain(`REMOVED:${peanutDish.id}:ALLERGEN_BLOCKED`);
  await expect(addToCart(u, peanutDish.id)).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
  await setConstraints(u, { max_eta_minutes: 5 });
  await expect(addToCart(u, "D0001")).rejects.toMatchObject({ code: "ETA_EXCEEDED" });
});

test("a dish from another city is allowed with a warning (Review Focus 3)", async () => {
  const u = await makeUser({ city: "Mumbai", diet: "nonveg" });
  const c = await addToCart(u, "D0001");
  expect(c.items).toHaveLength(1);
  expect(c.warnings).toContain("FAR_FROM_ADDRESS");
  expect(c.eta_minutes).toBeGreaterThan(1000);
});

test("carts are per user", async () => {
  const a = await makeUser();
  const b = await makeUser();
  await addToCart(a, "D0001");
  expect((await getCart(b)).items).toHaveLength(0);
});

test("clearCart keeps the stated constraints", async () => {
  const u = await makeUser({ diet: "nonveg" });
  await setConstraints(u, { max_total: 400 });
  await addToCart(u, "D0001");
  const c = await clearCart(u);
  expect(c.items).toHaveLength(0);
  expect(c.restaurant).toBeNull();
  expect(c.constraints).toEqual({ max_total: 400 });
});

test("setConstraints rejects a negative max_total", async () => {
  const u = await makeUser();
  await expect(setConstraints(u, { max_total: -5 })).rejects.toMatchObject({ code: "INVALID_INPUT" });
});

test("updateCartItem increases re-check budget and ETA, and failures change nothing", async () => {
  const u = await makeUser({ diet: "nonveg" });
  await setConstraints(u, { max_total: 400 });
  await addToCart(u, "D0001");
  await expect(updateCartItem(u, "D0001", 2)).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  for (const q of [-1, 1.5, 51]) {
    await expect(updateCartItem(u, "D0001", q)).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
  }
  // ETA does not grow with quantity, so lower the limit below the current ETA, then try to increase.
  await setConstraints(u, { max_eta_minutes: 5 });
  await expect(updateCartItem(u, "D0001", 2)).rejects.toMatchObject({ code: "ETA_EXCEEDED" });
  const c = await getCart(u);
  expect(c.items[0].quantity).toBe(1);
  expect(c.total).toBe(343);
});

test("setConstraints: null or empty unsets, and bad values are rejected", async () => {
  const u = await makeUser({ diet: "nonveg" });
  await setConstraints(u, { max_total: 400 });
  const c = await setConstraints(u, {});
  expect(c.constraints).not.toHaveProperty("max_total");
  expect((await addToCart(u, "D0001", 2)).total).toBe(686);
  await clearCart(u);
  await setConstraints(u, { max_eta_minutes: 5 });
  expect((await setConstraints(u, { max_eta_minutes: null as unknown as undefined })).constraints).toEqual({});
  for (const bad of [{ max_eta_minutes: 0 }, { max_total: 1.5 }, { max_total: "400" as unknown as number }]) {
    await expect(setConstraints(u, bad)).rejects.toMatchObject({ code: "INVALID_INPUT" });
  }
});

test("setConstraints removes dishes a stricter diet forbids", async () => {
  const u = await makeUser({ diet: "nonveg" });
  await addToCart(u, "D0002"); // Chettinad Chicken, nonveg
  const c = await setConstraints(u, { diet: "veg" });
  expect(c.items).toHaveLength(0);
  expect(c.restaurant).toBeNull();
  expect(c.warnings).toContain("REMOVED:D0002:DIET_BLOCKED");
});

test("setConstraints vegan also excludes dairy", async () => {
  const u = await makeUser({ diet: "nonveg" });
  const dairy = allDishes().find(
    (d) => d.veg_type === "veg" && d.allergens.includes("dairy") && getRestaurant(d.restaurant_id)!.is_open,
  )!;
  await addToCart(u, dairy.id);
  const c = await setConstraints(u, { diet: "vegan" as unknown as "veg" });
  expect(c.constraints.exclude_allergens).toEqual(expect.arrayContaining(["dairy", "egg"]));
  expect(c.items).toHaveLength(0);
  expect(c.restaurant).toBeNull();
  expect(c.warnings).toContain(`REMOVED:${dairy.id}:ALLERGEN_BLOCKED`);
});

test("set_constraints maps allergen spellings, so a \"tree nut\" limit blocks a tree_nut dish", async () => {
  const u = await makeUser({ diet: "nonveg" });
  const treeNut = allDishes().find((d) => d.allergens.includes("tree_nut") && getRestaurant(d.restaurant_id)!.is_open)!;
  const c = await setConstraints(u, { exclude_allergens: ["tree nut"] });
  expect(c.constraints.exclude_allergens).toEqual(["tree_nut"]);
  await expect(addToCart(u, treeNut.id)).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
});

test("cart writes check the profile as it is now, not the cached copy passed in", async () => {
  // `stale` stands for a Profile from the token cache: it says no allergens and a ₹500 budget.
  const stale = await makeUser({ diet: "nonveg" });
  const peanutDish = dishesOf("R001").find((d) => d.allergens.includes("peanut"))!;
  await addToCart(stale, peanutDish.id);
  await updateProfile(stale, { allergens: ["peanut"], default_budget: 2000 });

  // set_constraints removes the dish the profile now forbids.
  const c = await setConstraints(stale, {});
  expect(c.items).toHaveLength(0);
  expect(c.warnings).toContain(`REMOVED:${peanutDish.id}:ALLERGEN_BLOCKED`);
  // add_to_cart refuses it.
  await expect(addToCart(stale, peanutDish.id)).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
  // Both writes judge the total against the new ₹2,000 budget.
  expect(await addToCart(stale, "D0001", 5)).toMatchObject({ total: 1715, within_budget: true, over_budget_by: 0 });
  expect(await updateCartItem(stale, "D0001", 6)).toMatchObject({ total: 2058, within_budget: false, over_budget_by: 58 });
});

test("updateCartItem refuses to raise the quantity of a dish the profile now forbids, but may lower or remove it", async () => {
  const u = await makeUser({ diet: "nonveg" });
  const peanutDish = dishesOf("R001").find((d) => d.allergens.includes("peanut"))!;
  await addToCart(u, peanutDish.id, 2);
  await updateProfile(u, { allergens: ["peanut"] });
  await expect(updateCartItem(u, peanutDish.id, 3)).rejects.toMatchObject({ code: "ALLERGEN_BLOCKED" });
  expect((await getCart(u)).items[0].quantity).toBe(2);
  // Lowering it or taking it out moves the cart towards safe, so both are allowed.
  expect((await updateCartItem(u, peanutDish.id, 1)).items[0].quantity).toBe(1);
  expect((await updateCartItem(u, peanutDish.id, 0)).items).toHaveLength(0);
});
