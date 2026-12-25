import { createHash } from "node:crypto";
import restaurantsJson from "../../data/restaurants.json";
import dishesJson from "../../data/dishes.json";
import { sanitizeDescription } from "./sanitize";
import type { City, Dish, Restaurant } from "./types";
import { nameHintedAllergens } from "./vocab";

// The JSON types city and veg_type as plain strings; the dataset only uses the unions, so cast once here.
const restaurants: Restaurant[] = restaurantsJson.map((r) => ({
  id: r.id,
  name: r.name,
  city: r.city as City,
  cuisine: r.cuisine,
  description_raw: r.description,
  description_safe: sanitizeDescription(r.description).safe,
  lat: r.lat,
  lng: r.lng,
  rating: r.rating,
  open_hours: r.open_hours,
  is_open: r.is_open,
  price_band: r.price_band,
}));

const dishes: Dish[] = dishesJson.map((d) => ({
  id: d.id,
  restaurant_id: d.restaurant_id,
  name: d.name,
  veg_type: d.veg_type as Dish["veg_type"],
  jain_friendly: d.jain_friendly,
  spice_level: d.spice_level,
  allergens: d.allergens,
  name_hinted_allergens: nameHintedAllergens(d.name, d.allergens),
  price: d.price,
  prep_minutes: d.prep_minutes,
  rating: d.rating,
}));

const restaurantById = new Map<string, Restaurant>();
const restaurantsByCity = new Map<City, Restaurant[]>();
for (const r of restaurants) {
  restaurantById.set(r.id, r);
  const inCity = restaurantsByCity.get(r.city) ?? [];
  inCity.push(r);
  restaurantsByCity.set(r.city, inCity);
}

const dishById = new Map<string, Dish>();
const dishesByRestaurant = new Map<string, Dish[]>();
for (const d of dishes) {
  dishById.set(d.id, d);
  const menu = dishesByRestaurant.get(d.restaurant_id) ?? [];
  menu.push(d);
  dishesByRestaurant.set(d.restaurant_id, menu);
}

// The one place ids are cleaned: trim and upper-case, then an exact lookup.
function cleanId(id: string): string {
  return id.trim().toUpperCase();
}

export function getRestaurant(id: string): Restaurant | undefined {
  return restaurantById.get(cleanId(id));
}

export function getDish(id: string): Dish | undefined {
  return dishById.get(cleanId(id));
}

export function dishesOf(restaurantId: string): Dish[] {
  return dishesByRestaurant.get(cleanId(restaurantId)) ?? [];
}

export function restaurantsIn(city: City): Restaurant[] {
  return restaurantsByCity.get(city) ?? [];
}

export function allRestaurants(): Restaurant[] {
  return restaurants;
}

export function allDishes(): Dish[] {
  return dishes;
}

// The cuisines restaurants list, each once, in dataset order: the eight the cuisine filter accepts.
export const CUISINES: string[] = [...new Set(restaurants.map((r) => r.cuisine))];

// Fingerprint of every dish id and price, so the database seed can be checked against this catalogue.
export function catalogueChecksum(): string {
  const lines = [...dishes].sort((a, b) => (a.id < b.id ? -1 : 1)).map((d) => `${d.id}:${d.price}`);
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}
