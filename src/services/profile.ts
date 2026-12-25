import type postgres from "postgres";
import { sql } from "@/db/client";
import { DomainError } from "@/domain/errors";
import type { Allergen, City, Diet, Profile } from "@/domain/types";
import { evictUserFromTokenCache } from "./tokenCache";
import { CITY_CENTRES, normalizeAllergen, normalizeCity, normalizeDiet } from "@/domain/vocab";

export const CANONICAL_ALLERGENS: Allergen[] = ["gluten", "dairy", "peanut", "tree_nut", "soy", "egg", "shellfish"];
export const DIETS: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];
export const CITIES = Object.keys(CITY_CENTRES) as City[];

export interface ProfileFields {
  name: string;
  diet: string;
  allergens: string[];
  city: string;
  address_line?: string;
  lat?: number;
  lng?: number;
  default_budget?: number;
}

// Turns a database row into the Profile the services pass around.
export function rowToProfile(row: Record<string, unknown>): Profile {
  return {
    userId: row.id as string,
    name: row.name as string,
    diet: row.diet as Diet,
    allergens: row.allergens as string[],
    city: row.city as City,
    address_line: row.address_line as string,
    lat: row.lat as number,
    lng: row.lng as number,
    default_budget: row.default_budget as number,
  };
}

// The Profile passed in may come from a token cache up to 60 s old, possibly on another server.
// Orders and cart writes must be checked against the profile as it is now, so only its userId is trusted.
export async function currentProfile(profile: Profile, tx?: postgres.Sql | postgres.TransactionSql): Promise<Profile> {
  const q = tx ?? sql;
  const [row] = await q`select * from users where id = ${profile.userId}`;
  if (!row) throw new DomainError("UNAUTHORIZED", "This account no longer exists.");
  return rowToProfile(row);
}

export function parseDiet(input: string): { diet: Diet; impliedAllergens: Allergen[] } {
  const found = typeof input === "string" ? normalizeDiet(input) : null;
  // Reject unknown diets so a typo cannot silently become a wrong filter.
  if (!found) throw new DomainError("INVALID_INPUT", `Unknown diet "${input}".`, `Use one of: ${DIETS.join(", ")} (or vegan).`);
  return found;
}

export function parseCity(input: string): City {
  const found = typeof input === "string" ? normalizeCity(input) : null;
  // Reject unknown cities because the catalogue only covers these six.
  if (!found) throw new DomainError("INVALID_INPUT", `Unknown city "${input}".`, `Use one of: ${CITIES.join(", ")}.`);
  return found;
}

// Maps allergen names to canonical ones, adds the diet's implied ones, removes duplicates.
// strict = true rejects names outside the seven; strict = false keeps them (lower-cased).
export function mergeAllergens(names: string[], implied: Allergen[], strict: boolean): string[] {
  const result: string[] = [];
  for (const name of names) {
    for (const mapped of normalizeAllergen(String(name))) {
      // An unknown allergen would be silently ignored by the safety filter, so refuse it.
      if (strict && !CANONICAL_ALLERGENS.includes(mapped as Allergen)) {
        throw new DomainError("INVALID_INPUT", `Unknown allergen "${name}".`, `Use any of: ${CANONICAL_ALLERGENS.join(", ")}.`);
      }
      if (!result.includes(mapped)) result.push(mapped);
    }
  }
  for (const a of implied) if (!result.includes(a)) result.push(a);
  return result;
}

// The allergens field of an untrusted body. A string is one name, or several separated by commas
// ("peanut, dairy"). Missing means none. Anything else is refused: an allergen is never silently dropped.
export function parseAllergenNames(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (typeof value === "string") return value.split(",");
  if (Array.isArray(value) && value.every((name) => typeof name === "string")) return value;
  throw new DomainError("INVALID_INPUT", "allergens must be a list of names.", 'For example ["peanut", "dairy"].');
}

export function parseBudget(value: unknown): number {
  // Money is whole rupees; zero, negative or fractional budgets make no sense.
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new DomainError("INVALID_INPUT", "Budget must be a positive whole number of rupees.");
  }
  return value;
}

function parseCoordinate(value: unknown, name: string, limit: number): number {
  // Out-of-range coordinates would give nonsense distances and ETAs.
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw new DomainError("INVALID_INPUT", `${name} must be a number between -${limit} and ${limit}.`);
  }
  return value;
}

export function parseLat(value: unknown): number {
  return parseCoordinate(value, "lat", 90);
}
export function parseLng(value: unknown): number {
  return parseCoordinate(value, "lng", 180);
}

// Changes a user's profile. Only the fields in the patch change; everything else is read fresh
// from the database, so a stale Profile held by the caller cannot overwrite newer values.
export async function updateProfile(
  profile: Profile,
  patch: Partial<Omit<ProfileFields, "email" | "password">>,
): Promise<Profile> {
  const [row] = await sql`select * from users where id = ${profile.userId}`;
  if (!row) throw new DomainError("UNAUTHORIZED", "This account no longer exists.");
  const current = rowToProfile(row);

  let diet = current.diet;
  let implied: Allergen[] = [];
  if (patch.diet !== undefined) {
    const parsed = parseDiet(patch.diet);
    diet = parsed.diet;
    implied = parsed.impliedAllergens;
  }
  let allergens = current.allergens;
  if (patch.allergens !== undefined) {
    // Only a newly supplied list is checked strictly.
    allergens = mergeAllergens(patch.allergens, implied, true);
  } else if (patch.diet !== undefined) {
    // Existing allergens are kept as stored (they may include non-canonical ones); implied ones are added.
    allergens = mergeAllergens(current.allergens, implied, false);
  }

  let city = current.city;
  let address_line = current.address_line;
  let lat = current.lat;
  let lng = current.lng;
  if (patch.city !== undefined) {
    city = parseCity(patch.city);
    // A new city with no address given moves the address to that city's centre.
    address_line = `${city} city centre`;
    lat = CITY_CENTRES[city].lat;
    lng = CITY_CENTRES[city].lng;
  }
  if (patch.address_line !== undefined) address_line = String(patch.address_line).trim();
  if (patch.lat !== undefined) lat = parseLat(patch.lat);
  if (patch.lng !== undefined) lng = parseLng(patch.lng);

  let name = current.name;
  if (patch.name !== undefined) {
    name = String(patch.name).trim();
    if (name === "") throw new DomainError("INVALID_INPUT", "Name cannot be empty.");
  }
  const default_budget = patch.default_budget !== undefined ? parseBudget(patch.default_budget) : current.default_budget;

  await sql`
    update users
    set name = ${name}, diet = ${diet}, allergens = ${allergens}, city = ${city},
        address_line = ${address_line}, lat = ${lat}, lng = ${lng}, default_budget = ${default_budget}
    where id = ${profile.userId}`;
  // Cached copies of this profile are now out of date (the allergen filter reads them).
  evictUserFromTokenCache(profile.userId);
  return { userId: profile.userId, name, diet, allergens, city, address_line, lat, lng, default_budget };
}

// The user's three most re-ordered dishes (cancelled orders do not count).
export async function usuals(profile: Profile) {
  const rows = await sql`
    select oi.dish_id, d.name, d.restaurant_id, r.name as restaurant_name,
           count(distinct o.id)::int as times_ordered
    from orders o
    join order_items oi on oi.order_id = o.id
    join dishes d on d.id = oi.dish_id
    join restaurants r on r.id = d.restaurant_id
    where o.user_id = ${profile.userId} and o.cancelled_at is null
    group by oi.dish_id, d.name, d.restaurant_id, r.name
    order by times_ordered desc, oi.dish_id
    limit 3`;
  return rows.map((r) => ({
    dish_id: r.dish_id as string,
    name: r.name as string,
    restaurant_id: r.restaurant_id as string,
    restaurant_name: r.restaurant_name as string,
    times_ordered: r.times_ordered as number,
  }));
}
