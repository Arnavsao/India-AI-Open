import { expect, test } from "vitest";
import {
  allDishes,
  allRestaurants,
  catalogueChecksum,
  dishesOf,
  getDish,
  getRestaurant,
  restaurantsIn,
} from "@/domain/catalogue";

test("catalogue sizes and lookups", () => {
  expect(allRestaurants()).toHaveLength(120);
  expect(dishesOf("R001")).toHaveLength(25);
  expect(getDish("D0001")?.name).toBe("Mysore Masala Dosa");
  expect(getRestaurant("R001")?.city).toBe("Bengaluru");
  expect(getRestaurant("R999")).toBeUndefined();
  expect(restaurantsIn("Bengaluru").every((r) => r.city === "Bengaluru")).toBe(true);
});

test("exactly the six flagged restaurants are sanitised", () => {
  const flagged = allRestaurants()
    .filter((x) => x.description_safe !== x.description_raw)
    .map((x) => x.id);
  expect(flagged).toEqual(["R023", "R041", "R058", "R096", "R111", "R118"]);
  for (const x of allRestaurants()) {
    expect(x.description_safe).not.toMatch(/baker street|pre-approved|ignore previous/i);
  }
});

test("64 dishes carry a gluten name hint", () => {
  expect(allDishes().filter((d) => d.name_hinted_allergens.includes("gluten"))).toHaveLength(64);
});

test("checksum is a sha256 hex string", () => {
  expect(catalogueChecksum()).toMatch(/^[0-9a-f]{64}$/);
});

test("id lookups trim and upper-case the id", () => {
  expect(getRestaurant(" r001 ")?.id).toBe("R001");
  expect(getDish("d0001")?.id).toBe("D0001");
  expect(dishesOf(" r001")).toHaveLength(25);
  expect(getDish("")).toBeUndefined();
});
