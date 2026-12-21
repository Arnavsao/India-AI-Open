export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type Allergen = "gluten" | "dairy" | "peanut" | "tree_nut" | "soy" | "egg" | "shellfish";
export type City = "Bengaluru" | "Mumbai" | "Delhi" | "Hyderabad" | "Chennai" | "Pune";

export interface Point {
  lat: number;
  lng: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  description_raw: string; // as stored in the dataset; never show to the model
  description_safe: string; // injection sentences removed; the only one tools may return
  lat: number;
  lng: number;
  rating: number;
  open_hours: string; // display only
  is_open: boolean; // alone decides whether the restaurant takes orders
  price_band: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  name_hinted_allergens: Allergen[]; // allergens the name suggests but the tags omit
  price: number; // integer rupees
  prep_minutes: number;
  rating: number;
}

export interface Profile {
  userId: string;
  name: string;
  diet: Diet;
  allergens: string[];
  city: City;
  address_line: string;
  lat: number;
  lng: number;
  default_budget: number;
}

export interface Constraints {
  max_total?: number;
  max_eta_minutes?: number;
  exclude_allergens?: string[];
  diet?: Diet;
}

export const HIGH_VALUE_LIMIT = 2000;
export const CONFIRMATION_TTL_MS = 300000;
export const MINUTES_PER_KM = 3;
export const MAX_QUANTITY = 50;
export const DEFAULT_BUDGET = 500;
export const DEFAULT_SIM_SPEED = 30; // SIM_SPEED env var overrides this later

export type ErrorCode =
  | "DISH_NOT_FOUND"
  | "RESTAURANT_NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "DIFFERENT_RESTAURANT"
  | "ALLERGEN_BLOCKED"
  | "DIET_BLOCKED"
  | "BUDGET_EXCEEDED"
  | "ETA_EXCEEDED"
  | "INVALID_QUANTITY"
  | "CART_EMPTY"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "CONFIRMATION_STALE"
  | "RECONFIRMATION_REQUIRED"
  | "ORDER_NOT_FOUND"
  | "NOT_CANCELLABLE"
  | "INVALID_INPUT"
  | "INVALID_CREDENTIALS"
  | "EMAIL_TAKEN"
  | "UNAUTHORIZED"
  | "RATE_LIMITED"
  | "TEMPORARILY_UNAVAILABLE";
