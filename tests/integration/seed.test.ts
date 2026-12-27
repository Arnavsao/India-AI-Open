import { expect, test } from "vitest";
import { sql } from "@/db/client";
import { catalogueChecksum, getRestaurant } from "@/domain/catalogue";

test("seeded catalogue matches the in-memory catalogue", async () => {
  const [{ r }] = await sql`select count(*)::int as r from restaurants`;
  const [{ d }] = await sql`select count(*)::int as d from dishes`;
  expect(r).toBe(120);
  expect(d).toBe(3000);
  const [{ checksum }] = await sql`select checksum from catalogue_meta where id = 1`;
  expect(checksum).toBe(catalogueChecksum());
  const [row] = await sql`select description_safe from restaurants where id = 'R023'`;
  expect(row.description_safe).toBe(getRestaurant("R023")!.description_safe);
});

test("row level security is on for every table", async () => {
  const rows = await sql`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`;
  expect(rows).toHaveLength(0);
});
