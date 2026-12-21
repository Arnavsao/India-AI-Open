import { afterAll } from "vitest";
import { sql } from "@/db/client";
import { CITY_CENTRES, normalizeCity, normalizeDiet } from "@/domain/vocab";
import type { Diet, Profile } from "@/domain/types";

// Close the connection pool so vitest can exit.
afterAll(() => sql.end());

// Empties every table that tests write to. The catalogue (restaurants, dishes, catalogue_meta) is kept.
export async function resetMutableTables(): Promise<void> {
  await sql`
    truncate users, auth_tokens, carts, cart_items, order_confirmations, orders, order_items, rate_limits
    cascade`;
}

// Inserts a user straight into the database and returns it as a Profile.
export async function makeUser(
  over: Partial<{ diet: Diet; allergens: string[]; city: string; budget: number }> = {},
): Promise<Profile> {
  const diet = normalizeDiet(over.diet ?? "nonveg")!.diet;
  const city = normalizeCity(over.city ?? "Bengaluru")!;
  const allergens = over.allergens ?? [];
  const budget = over.budget ?? 500;
  const { lat, lng } = CITY_CENTRES[city];
  const [row] = await sql`
    insert into users (name, diet, allergens, city, lat, lng, default_budget, created_at)
    values ('Test User', ${diet}, ${allergens}, ${city}, ${lat}, ${lng}, ${budget}, ${new Date()})
    returning id`;
  return {
    userId: row.id,
    name: "Test User",
    diet,
    allergens,
    city,
    address_line: "",
    lat,
    lng,
    default_budget: budget,
  };
}
