import { expect, test } from "vitest";
import restaurants from "../../data/restaurants.json";
import dishes from "../../data/dishes.json";
import intents from "../../data/intents.json";

test("dataset has the documented shape", () => {
  expect(restaurants).toHaveLength(120);
  expect(dishes).toHaveLength(3000);
  expect(intents).toHaveLength(40);
  expect(restaurants[0].id).toBe("R001");
  expect(dishes[0]).toMatchObject({ id: "D0001", restaurant_id: "R001", price: 343 });
  expect(restaurants.filter((r) => !r.is_open).map((r) => r.id)).toEqual([
    "R013", "R026", "R039", "R052", "R065", "R078", "R091", "R104", "R117",
  ]);
});
