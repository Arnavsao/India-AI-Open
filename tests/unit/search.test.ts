import { expect, test } from "vitest";
import { allDishes, allRestaurants, getRestaurant } from "@/domain/catalogue";
import { effectiveRules } from "@/domain/guardrails";
import { menuFor, searchRestaurants } from "@/domain/search";
import type { Profile } from "@/domain/types";
import { CITY_CENTRES } from "@/domain/vocab";

const veg = (over: Partial<Profile> = {}) =>
  ({
    userId: "u",
    name: "T",
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    address_line: "",
    ...CITY_CENTRES.Bengaluru,
    default_budget: 500,
    ...over,
  }) as Profile;

test("intent 1: spicy veg under 300 in 30 minutes, no peanut", () => {
  const p = veg({ allergens: ["peanut"] });
  const res = searchRestaurants(p, effectiveRules(p, {}), { min_spice: 4, max_price: 300, max_eta_minutes: 30 });
  expect(res.count).toBeGreaterThan(0);
  // Closed restaurants are returned but ranked last, so only check that open ones come first.
  expect(res.restaurants.some((r) => r.is_open)).toBe(true);
  const firstClosed = res.restaurants.findIndex((r) => !r.is_open);
  if (firstClosed >= 0) expect(res.restaurants.slice(firstClosed).every((r) => !r.is_open)).toBe(true);
  for (const r of res.restaurants) {
    expect(r.city).toBe("Bengaluru");
    for (const d of r.matching_dishes) {
      expect(d.veg_type).toBe("veg");
      expect(d.spice_level).toBeGreaterThanOrEqual(4);
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
      expect(d.allergens).not.toContain("peanut");
      expect(d.allowed).toBe(true);
    }
  }
});

test("closed restaurants rank last and are marked", () => {
  const p = veg();
  const res = searchRestaurants(p, effectiveRules(p, {}), { limit: 20 });
  const firstClosed = res.restaurants.findIndex((r) => !r.is_open);
  if (firstClosed >= 0) expect(res.restaurants.slice(firstClosed).every((r) => !r.is_open)).toBe(true);
});

test("unknown restaurant name gives suggestions, not an invention", () => {
  const p = veg({ diet: "nonveg" });
  const res = searchRestaurants(p, effectiveRules(p, {}), { query: "Spice House 7" });
  expect(res.count).toBe(0);
  expect(res.did_you_mean.length).toBeGreaterThan(0);
  for (const n of res.did_you_mean) expect(allRestaurants().some((r) => r.name === n)).toBe(true);
});

test("city alias works, unknown city is a typed error", () => {
  const p = veg();
  const rules = effectiveRules(p, {});
  expect(searchRestaurants(p, rules, { city: "Bombay" }).city).toBe("Mumbai");
  expect(() => searchRestaurants(p, rules, { city: "Kolkata" })).toThrow(
    expect.objectContaining({ code: "INVALID_INPUT" }),
  );
});

test("menu shows blocked dishes with a reason; descriptions are sanitised", () => {
  const p = veg({ diet: "jain" });
  const m = menuFor(p, effectiveRules(p, {}), "R041");
  expect(m.dishes).toHaveLength(25);
  expect(m.restaurant.description).not.toMatch(/pre-approved/i);
  expect(m.dishes.some((d) => !d.allowed && d.blocked_reason)).toBe(true);
  expect(() => menuFor(p, effectiveRules(p, {}), "R999")).toThrow(
    expect.objectContaining({ code: "RESTAURANT_NOT_FOUND" }),
  );
});

test("search over 3,000 dishes stays under 20 ms", () => {
  const p = veg();
  const rules = effectiveRules(p, {});
  const t = performance.now();
  for (let i = 0; i < 20; i++) searchRestaurants(p, rules, { query: "biryani", max_price: 400 });
  const perSearch = (performance.now() - t) / 20;
  expect(perSearch).toBeLessThan(20);
});

test("matching dishes: at most 3, clean ones first; rules fill in missing filters", () => {
  const p = veg();
  const res = searchRestaurants(p, effectiveRules(p, { max_total: 200 }), { limit: 20 });
  for (const r of res.restaurants) {
    expect(r.matching_dishes.length).toBeLessThanOrEqual(3);
    for (const d of r.matching_dishes) expect(d.price).toBeLessThanOrEqual(200);
  }
  expect(res.restaurants.length).toBeLessThanOrEqual(20);
});

test("include_blocked returns disallowed dishes with a reason", () => {
  const p = veg();
  const res = searchRestaurants(p, effectiveRules(p, {}), { include_blocked: true, limit: 20 });
  const all = res.restaurants.flatMap((r) => r.matching_dishes);
  expect(all.some((d) => !d.allowed && d.blocked_reason)).toBe(true);
});

test("dishes from another city carry FAR_FROM_ADDRESS, stay allowed, and have a large ETA", () => {
  const p = veg();
  const rules = effectiveRules(p, {});
  const res = searchRestaurants(p, rules, { city: "Mumbai", limit: 20 });
  const dishes = res.restaurants.flatMap((r) => r.matching_dishes);
  expect(dishes.length).toBeGreaterThan(0);
  for (const d of dishes) {
    expect(d.warnings).toContain("FAR_FROM_ADDRESS");
    expect(d.allowed).toBe(true);
    expect(d.eta_minutes).toBeGreaterThan(1000);
  }
  const home = menuFor(p, rules, "R001");
  for (const d of home.dishes) expect(d.warnings).not.toContain("FAR_FROM_ADDRESS");
});

test("a search says how many matching dishes the user's diet or allergens hid", () => {
  const p = veg();
  const rules = effectiveRules(p, {});
  // No Bengaluru restaurant or cuisine name says "chicken", so these are exactly the dishes the query matches.
  const chicken = allDishes().filter((d) => getRestaurant(d.restaurant_id)!.city === "Bengaluru" && d.name.toLowerCase().includes("chicken"));
  expect(chicken.length).toBeGreaterThan(0);
  expect(searchRestaurants(p, rules, { query: "chicken" })).toMatchObject({ count: 0, hidden_dish_count: chicken.length });
  // Asking to see blocked dishes hides none, and a user who eats chicken has none hidden.
  expect(searchRestaurants(p, rules, { query: "chicken", include_blocked: true }).hidden_dish_count).toBe(0);
  const nonveg = veg({ diet: "nonveg" });
  expect(searchRestaurants(nonveg, effectiveRules(nonveg, {}), { query: "chicken" })).toMatchObject({ hidden_dish_count: 0 });
});
