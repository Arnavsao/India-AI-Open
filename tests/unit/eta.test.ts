import { expect, test } from "vitest";
import { cartEta, dishEta, haversineKm, travelMinutes } from "@/domain/eta";
import { getDish, getRestaurant } from "@/domain/catalogue";
import { CITY_CENTRES } from "@/domain/vocab";

test("haversine distance", () => {
  expect(haversineKm({ lat: 12.968, lng: 77.5871 }, { lat: 12.968, lng: 77.5871 })).toBe(0);
  expect(haversineKm({ lat: 12.968, lng: 77.5871 }, { lat: 13.04221, lng: 77.61355 })).toBeCloseTo(8.7, 0);
});

test("travel, dish and cart ETA", () => {
  const r1 = getRestaurant("R001")!;
  const d1 = getDish("D0001")!;
  expect(dishEta(d1, r1, CITY_CENTRES.Bengaluru)).toBe(10 + travelMinutes(r1, CITY_CENTRES.Bengaluru));
  expect(cartEta([10, 30, 18], r1, CITY_CENTRES.Bengaluru)).toBe(30 + travelMinutes(r1, CITY_CENTRES.Bengaluru));
  expect(travelMinutes({ lat: 0, lng: 0 }, { lat: 0, lng: 0.01 })).toBe(4); // 1.11 km x 3 -> ceil 3.34
});
