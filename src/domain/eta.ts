import type { Dish, Point, Restaurant } from "./types";
import { MINUTES_PER_KM } from "./types";

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

// Great-circle distance in km between two points.
export function haversineKm(a: Point, b: Point): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

// Whole minutes of travel, rounded up so we never promise a faster delivery than we can keep.
export function travelMinutes(from: Point, to: Point): number {
  return Math.ceil(haversineKm(from, to) * MINUTES_PER_KM);
}

// One dish: its preparation time plus the ride to the customer.
export function dishEta(dish: Dish, restaurant: Restaurant, to: Point): number {
  return dish.prep_minutes + travelMinutes(restaurant, to);
}

// A cart is cooked in parallel, so only the slowest dish counts, plus the ride.
export function cartEta(prepMinutes: number[], restaurant: Restaurant, to: Point): number {
  return Math.max(...prepMinutes) + travelMinutes(restaurant, to);
}
