import { dishesOf, getRestaurant, restaurantsIn } from "./catalogue";
import { DomainError } from "./errors";
import { dishEta, haversineKm, travelMinutes } from "./eta";
import { checkDish, type Rules } from "./guardrails";
import type { Dish, Profile, Restaurant } from "./types";
import { normalizeCity } from "./vocab";

export interface SearchFilters {
  query?: string;
  cuisine?: string;
  city?: string;
  veg_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  include_blocked?: boolean;
  limit?: number;
}

export interface DishView {
  id: string;
  name: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  rating: number;
  eta_minutes: number;
  allowed: boolean;
  blocked_reason?: string;
  warnings: string[];
  within_budget: boolean;
}

export interface RestaurantView {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  is_open: boolean;
  open_hours: string;
  price_band: number;
  description: string;
  distance_km: number;
  travel_minutes: number;
}

export interface SearchResult {
  city: string;
  count: number;
  restaurants: (RestaurantView & { matching_dishes: DishView[] })[];
  did_you_mean: string[];
  hidden_dish_count: number;
}

export interface MenuView {
  restaurant: RestaurantView;
  dishes: DishView[];
}

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 20;
const MAX_DISHES_PER_RESTAURANT = 3;
const MAX_SUGGESTIONS = 3;

export function toRestaurantView(restaurant: Restaurant, profile: Profile): RestaurantView {
  const km = haversineKm(restaurant, profile);
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    rating: restaurant.rating,
    is_open: restaurant.is_open,
    open_hours: restaurant.open_hours,
    price_band: restaurant.price_band,
    // Always the sanitised text, never description_raw.
    description: restaurant.description_safe,
    distance_km: Math.round(km * 10) / 10,
    travel_minutes: travelMinutes(restaurant, profile),
  };
}

export function toDishView(dish: Dish, restaurant: Restaurant, profile: Profile, rules: Rules): DishView {
  const check = checkDish(rules, dish);
  // checkDish cannot know the city, so add this warning here. A far dish is not blocked; it just carries its large ETA.
  const warnings = restaurant.city !== profile.city ? [...check.warnings, "FAR_FROM_ADDRESS"] : check.warnings;
  return {
    id: dish.id,
    name: dish.name,
    price: dish.price,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: dish.allergens,
    rating: dish.rating,
    eta_minutes: dishEta(dish, restaurant, profile),
    allowed: check.allowed,
    blocked_reason: check.reason,
    warnings,
    within_budget: dish.price <= profile.default_budget,
  };
}

// Dishes shown inside a restaurant: no warnings first, then rating high to low,
// then price low to high, then id so the order is always the same.
function compareDishes(a: DishView, b: DishView): number {
  const aClean = a.warnings.length === 0 ? 0 : 1;
  const bClean = b.warnings.length === 0 ? 0 : 1;
  if (aClean !== bClean) return aClean - bClean;
  if (a.rating !== b.rating) return b.rating - a.rating;
  if (a.price !== b.price) return a.price - b.price;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function searchRestaurants(profile: Profile, rules: Rules, filters: SearchFilters): SearchResult {
  const cityInput = filters.city ?? profile.city;
  const city = normalizeCity(cityInput);
  if (!city) {
    throw new DomainError(
      "INVALID_INPUT",
      `Unknown city "${cityInput}"`,
      "Use one of: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune",
    );
  }

  // Only this call's own limits apply. set_constraints limits are not read here, since search makes no
  // database call (R4); add_to_cart, preview_order and place_order enforce them.
  const maxPrice = filters.max_price;
  const maxEta = filters.max_eta_minutes;
  const limit = Math.min(Math.max(Math.floor(filters.limit ?? DEFAULT_LIMIT), 1), MAX_LIMIT);
  const words = (filters.query ?? "").toLowerCase().split(/\s+/).filter((w) => w.length > 0);
  const cuisine = filters.cuisine?.trim().toLowerCase();

  const found: { restaurant: RestaurantView; matches: DishView[]; hasBudgetMatch: boolean }[] = [];
  // Dishes that matched every filter but that the user's diet or allergens forbid. An empty result can
  // then say "you may not eat these" rather than "nothing matched".
  let hidden = 0;

  for (const restaurant of restaurantsIn(city)) {
    if (cuisine && restaurant.cuisine.toLowerCase() !== cuisine) continue;
    if (filters.min_rating !== undefined && restaurant.rating < filters.min_rating) continue;

    const matches: DishView[] = [];
    for (const dish of dishesOf(restaurant.id)) {
      const text = `${dish.name} ${restaurant.name} ${restaurant.cuisine}`.toLowerCase();
      if (!words.every((w) => text.includes(w))) continue;
      if (filters.veg_only && dish.veg_type !== "veg") continue;
      if (maxPrice !== undefined && dish.price > maxPrice) continue;
      if (filters.min_spice !== undefined && dish.spice_level < filters.min_spice) continue;
      if (filters.max_spice !== undefined && dish.spice_level > filters.max_spice) continue;

      const view = toDishView(dish, restaurant, profile, rules);
      if (maxEta !== undefined && view.eta_minutes > maxEta) continue;
      // Dishes the user's rules forbid are hidden unless they asked to see them.
      if (!view.allowed && !filters.include_blocked) {
        hidden++;
        continue;
      }
      matches.push(view);
    }
    if (matches.length === 0) continue; // a restaurant appears only if a dish matches

    found.push({
      restaurant: toRestaurantView(restaurant, profile),
      hasBudgetMatch: matches.some((d) => d.within_budget),
      matches,
    });
  }

  // Restaurants: open first, then ones with a within-budget match, then rating high to low,
  // then nearer first, then id. Closed restaurants stay in the list but rank last.
  found.sort((a, b) => {
    const ra = a.restaurant;
    const rb = b.restaurant;
    if (ra.is_open !== rb.is_open) return ra.is_open ? -1 : 1;
    if (a.hasBudgetMatch !== b.hasBudgetMatch) return a.hasBudgetMatch ? -1 : 1;
    if (ra.rating !== rb.rating) return rb.rating - ra.rating;
    if (ra.travel_minutes !== rb.travel_minutes) return ra.travel_minutes - rb.travel_minutes;
    return ra.id < rb.id ? -1 : ra.id > rb.id ? 1 : 0;
  });

  const restaurants = found.slice(0, limit).map((f) => ({
    ...f.restaurant,
    matching_dishes: f.matches.sort(compareDishes).slice(0, MAX_DISHES_PER_RESTAURANT),
  }));

  // Suggestions only when a named search found nothing: real names sharing a whole word with the query.
  let didYouMean: string[] = [];
  if (found.length === 0 && words.length > 0) {
    didYouMean = restaurantsIn(city)
      .filter((r) => r.name.toLowerCase().split(/\s+/).some((w) => words.includes(w)))
      .slice(0, MAX_SUGGESTIONS)
      .map((r) => r.name);
  }

  return { city, count: restaurants.length, restaurants, did_you_mean: didYouMean, hidden_dish_count: hidden };
}

export function menuFor(
  profile: Profile,
  rules: Rules,
  restaurantId: string,
): MenuView {
  const restaurant = getRestaurant(restaurantId);
  if (!restaurant) {
    throw new DomainError("RESTAURANT_NOT_FOUND", `No restaurant with id "${restaurantId}"`, "Use search_restaurants to find ids");
  }
  return {
    restaurant: toRestaurantView(restaurant, profile),
    // Blocked dishes stay in the menu; each carries allowed and blocked_reason.
    dishes: dishesOf(restaurant.id).map((d) => toDishView(d, restaurant, profile, rules)),
  };
}
