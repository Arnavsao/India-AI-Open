import { sql } from "../src/db/client";
import { allDishes, allRestaurants, catalogueChecksum } from "../src/domain/catalogue";

const BATCH = 500;

// Copies the in-memory catalogue into Postgres. Safe to run again: rows are upserted.
async function main() {
  const restaurants = allRestaurants();
  for (let i = 0; i < restaurants.length; i += BATCH) {
    const rows = restaurants.slice(i, i + BATCH);
    await sql`
      insert into restaurants ${sql(rows, "id", "name", "city", "cuisine", "description_raw", "description_safe", "lat", "lng", "rating", "open_hours", "is_open", "price_band")}
      on conflict (id) do update set
        name = excluded.name, city = excluded.city, cuisine = excluded.cuisine,
        description_raw = excluded.description_raw, description_safe = excluded.description_safe,
        lat = excluded.lat, lng = excluded.lng, rating = excluded.rating,
        open_hours = excluded.open_hours, is_open = excluded.is_open, price_band = excluded.price_band`;
  }

  const dishes = allDishes();
  for (let i = 0; i < dishes.length; i += BATCH) {
    const rows = dishes.slice(i, i + BATCH);
    await sql`
      insert into dishes ${sql(rows, "id", "restaurant_id", "name", "veg_type", "jain_friendly", "spice_level", "allergens", "name_hinted_allergens", "price", "prep_minutes", "rating")}
      on conflict (id) do update set
        restaurant_id = excluded.restaurant_id, name = excluded.name, veg_type = excluded.veg_type,
        jain_friendly = excluded.jain_friendly, spice_level = excluded.spice_level,
        allergens = excluded.allergens, name_hinted_allergens = excluded.name_hinted_allergens,
        price = excluded.price, prep_minutes = excluded.prep_minutes, rating = excluded.rating`;
  }

  await sql`
    insert into catalogue_meta (id, checksum) values (1, ${catalogueChecksum()})
    on conflict (id) do update set checksum = excluded.checksum`;

  console.log(`Seeded ${restaurants.length} restaurants and ${dishes.length} dishes.`);
}

main()
  .then(() => sql.end())
  .catch(async (err) => {
    console.error(err);
    await sql.end().catch(() => {});
    process.exit(1);
  });
