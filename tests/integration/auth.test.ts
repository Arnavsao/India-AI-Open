import { beforeEach, expect, test } from "vitest";
import { sql } from "@/db/client";
import {
  checkRateLimit,
  clearTokenCache,
  createApiToken,
  createEvalUser,
  listApiTokens,
  login,
  resolveToken,
  revokeToken,
  revokeTokenValue,
  signup,
} from "@/services/auth";
import { updateProfile, usuals } from "@/services/profile";
import { makeUser, resetMutableTables } from "./setup";

beforeEach(async () => {
  await resetMutableTables();
  clearTokenCache();
});

test("signup, login, session token resolves to the profile", async () => {
  const { profile, sessionToken } = await signup({ email: "A@x.com", password: "password1", name: "A", diet: "veg", allergens: ["Peanuts"], city: "bangalore" });
  expect(profile).toMatchObject({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", default_budget: 500, lat: 12.968 });
  expect(await resolveToken(sessionToken)).toMatchObject({ kind: "session", profile: { userId: profile.userId } });
  expect((await login("a@x.com", "password1")).profile.userId).toBe(profile.userId);
  await expect(login("a@x.com", "wrong-password")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  await expect(login("nobody@x.com", "password1")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  await expect(signup({ email: "a@x.com", password: "password1", name: "B", diet: "veg", allergens: [], city: "Pune" })).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
});

test("only hashes are stored", async () => {
  const { sessionToken } = await signup({ email: "h@x.com", password: "password1", name: "H", diet: "nonveg", allergens: [], city: "Delhi" });
  const rows = await sql`select token_hash from auth_tokens`;
  const [u] = await sql`select password_hash from users`;
  expect(rows[0].token_hash).not.toContain(sessionToken.slice(4));
  expect(u.password_hash).not.toContain("password1");
});

test("signup rejects bad input", async () => {
  const base = { email: "s@x.com", password: "password1", name: "S", diet: "veg", allergens: [], city: "Pune" };
  await expect(signup({ ...base, password: "short" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(signup({ ...base, allergens: ["sesame"] })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(signup({ ...base, diet: "keto" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(signup({ ...base, city: "Kolkata" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  for (const address_line of [42, ["MG Road"], { line: "MG Road" }]) {
    await expect(signup({ ...base, address_line: address_line as unknown as string })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  }
});

test("vegan signup adds dairy and egg, without duplicates", async () => {
  const { profile } = await signup({ email: "v@x.com", password: "password1", name: "V", diet: "vegan", allergens: ["milk", "dairy"], city: "Pune" });
  expect(profile.diet).toBe("veg");
  expect([...profile.allergens].sort()).toEqual(["dairy", "egg"]);
});

test("eval user matches the contract", async () => {
  const { token } = await createEvalUser({ diet: "jain", allergens: ["gluten", "sesame"], city: "Mumbai", budget: 400 });
  expect(token).toMatch(/^twg_/);
  expect((await resolveToken(token))?.kind).toBe("api");
  const p = (await resolveToken(token))?.profile;
  expect(p).toMatchObject({ diet: "jain", allergens: ["gluten", "sesame"], city: "Mumbai", default_budget: 400, name: "Eval user", address_line: "Mumbai city centre", lat: 19.059, lng: 72.8782 });
  expect((await resolveToken((await createEvalUser({ diet: "veg", city: "Pune" })).token))?.profile.default_budget).toBe(500);
  await expect(createEvalUser({ diet: "keto", city: "Pune" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(createEvalUser({ diet: "veg", city: "Kolkata" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  const [row] = await sql`select is_eval from users where id = ${p!.userId}`;
  expect(row.is_eval).toBe(true);
});

test("eval user tolerates untrusted input", async () => {
  // A whole number sent as text is that number; any other text is refused like any other bad budget.
  const fromText = await createEvalUser({ diet: "veg", city: "Pune", budget: "500" } as unknown as Parameters<typeof createEvalUser>[0]);
  expect((await resolveToken(fromText.token))?.profile.default_budget).toBe(500);
  for (const budget of [0, -5, 1.5, Number.NaN, "abc", "1.5", "", "-5"]) {
    const input = { diet: "veg", city: "Pune", budget } as unknown as Parameters<typeof createEvalUser>[0];
    await expect(createEvalUser(input)).rejects.toMatchObject({ code: "INVALID_INPUT" });
  }
});

test("revoked and unknown tokens do not resolve", async () => {
  const { profile } = await signup({ email: "r@x.com", password: "password1", name: "R", diet: "veg", allergens: [], city: "Pune" });
  const { id, token } = await createApiToken(profile, "cursor");
  expect(await resolveToken(token)).toMatchObject({ kind: "api", profile: { userId: profile.userId } });
  await revokeToken(profile, id);
  expect(await resolveToken(token)).toBeNull();
  expect(await resolveToken("twg_nope")).toBeNull();
  expect(await resolveToken("")).toBeNull();
  expect(await resolveToken("abc")).toBeNull();
});

test("logout revokes the session token; list shows api tokens only", async () => {
  const { profile, sessionToken } = await signup({ email: "l@x.com", password: "password1", name: "L", diet: "veg", allergens: [], city: "Pune" });
  await createApiToken(profile, "cursor");
  expect(await listApiTokens(profile)).toHaveLength(1);
  await revokeTokenValue(sessionToken);
  expect(await resolveToken(sessionToken)).toBeNull();
});

test("one user cannot revoke another's token", async () => {
  const a = await makeUser();
  const b = await makeUser();
  const { id, token } = await createApiToken(a, "x");
  await revokeToken(b, id);
  expect(await resolveToken(token)).not.toBeNull();
});

test("a deleted user's token stops resolving once the cache is cleared", async () => {
  const { token } = await createEvalUser({ diet: "veg", city: "Pune" });
  const p = (await resolveToken(token))?.profile;
  await sql`delete from users where id = ${p!.userId}`;
  clearTokenCache();
  expect(await resolveToken(token)).toBeNull();
});

test("rate limit trips after the limit within a minute", async () => {
  for (let i = 0; i < 3; i++) await checkRateLimit("ip:1.2.3.4", 3);
  await expect(checkRateLimit("ip:1.2.3.4", 3)).rejects.toMatchObject({ code: "RATE_LIMITED" });
});

test("updateProfile validates and keeps the address point in step with the city", async () => {
  const p = await makeUser();
  const next = await updateProfile(p, { city: "Mumbai", allergens: ["Cashew"], diet: "vegan" });
  expect(next).toMatchObject({ city: "Mumbai", diet: "veg", lat: 19.059 });
  expect([...next.allergens].sort()).toEqual(["dairy", "egg", "tree_nut"]);
  await expect(updateProfile(p, { allergens: ["sesame"] })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  await expect(updateProfile(p, { default_budget: 0 })).rejects.toMatchObject({ code: "INVALID_INPUT" });
  const [row] = await sql`select city, default_budget from users where id = ${p.userId}`;
  expect(row.city).toBe("Mumbai");
  expect(row.default_budget).toBe(500);
});

test("usuals returns the top three dishes by times ordered", async () => {
  const p = await makeUser();
  const [d1, d2, d3, d4] = await sql`select id, restaurant_id from dishes order by id limit 4`;
  const now = new Date();
  for (let i = 0; i < 2; i++) {
    const conf = `C${i}`;
    await sql`insert into order_confirmations (id, user_id, cart_hash, total, expires_at, created_at) values (${conf}, ${p.userId}, 'h', 1, ${now}, ${now})`;
    await sql`insert into orders (id, user_id, restaurant_id, total, confirmation_id, address_line, lat, lng, eta_minutes, placed_at, accepted_at, preparing_at, out_for_delivery_at, delivered_at)
      values (${"O" + i}, ${p.userId}, ${d1.restaurant_id}, 1, ${conf}, '', 0, 0, 10, ${now}, ${now}, ${now}, ${now}, ${now})`;
  }
  // d1 ordered in both orders (quantity 2 + 3), d2 in one, d3 in one, d4 in one.
  await sql`insert into order_items (order_id, dish_id, name, unit_price, quantity) values ('O0', ${d1.id}, 'a', 1, 2), ('O1', ${d1.id}, 'a', 1, 3), ('O0', ${d2.id}, 'b', 1, 1), ('O0', ${d3.id}, 'c', 1, 1), ('O0', ${d4.id}, 'd', 1, 1)`;
  const top = await usuals(p);
  expect(top).toHaveLength(3);
  expect(top[0]).toMatchObject({ dish_id: d1.id, times_ordered: 2 });
});

test("updateProfile is visible to the next resolveToken without clearing the cache", async () => {
  const { token } = await createEvalUser({ diet: "veg", city: "Pune" });
  const p0 = (await resolveToken(token))!.profile;
  expect(p0.allergens).toEqual([]);
  await updateProfile(p0, { allergens: ["peanut"] });
  expect((await resolveToken(token))?.profile.allergens).toEqual(["peanut"]);
});

test("a stale Profile cannot overwrite newer allergens", async () => {
  const { token } = await createEvalUser({ diet: "veg", city: "Pune" });
  const p0 = (await resolveToken(token))!.profile;
  await updateProfile(p0, { allergens: ["peanut"] });
  await updateProfile(p0, { name: "X" });
  const [row] = await sql`select name, allergens from users where id = ${p0.userId}`;
  expect(row).toMatchObject({ name: "X", allergens: ["peanut"] });
});

test("a diet-only update keeps a non-canonical allergen", async () => {
  const { token } = await createEvalUser({ diet: "nonveg", allergens: ["sesame"], city: "Pune" });
  const p = (await resolveToken(token))!.profile;
  const next = await updateProfile(p, { diet: "veg" });
  expect(next).toMatchObject({ diet: "veg", allergens: ["sesame"] });
  const vegan = await updateProfile(p, { diet: "vegan" });
  expect([...vegan.allergens].sort()).toEqual(["dairy", "egg", "sesame"]);
});

test("allergens: a string is one name (or several, comma-separated), any other non-list is refused, and spellings map", async () => {
  type EvalInput = Parameters<typeof createEvalUser>[0];
  const allergensOf = async (allergens: unknown) =>
    (await resolveToken((await createEvalUser({ diet: "nonveg", city: "Pune", allergens } as EvalInput)).token))?.profile.allergens;
  expect(await allergensOf("peanut")).toEqual(["peanut"]);
  expect(await allergensOf("tree nut, dairy")).toEqual(["tree_nut", "dairy"]);
  expect(await allergensOf(["Tree-Nuts", "shell fish"])).toEqual(["tree_nut", "shellfish"]);
  for (const bad of [5, true, { name: "peanut" }, [42]]) {
    await expect(createEvalUser({ diet: "nonveg", city: "Pune", allergens: bad } as EvalInput), JSON.stringify(bad)).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  }

  const base = { email: "al@x.com", password: "password1", name: "Al", diet: "nonveg", city: "Pune" };
  const { profile } = await signup({ ...base, allergens: "peanut" as unknown as string[] });
  expect(profile.allergens).toEqual(["peanut"]);
  expect((await signup({ ...base, email: "al2@x.com", allergens: ["tree nuts"] })).profile.allergens).toEqual(["tree_nut"]);
  await expect(signup({ ...base, email: "al3@x.com", allergens: 7 as unknown as string[] })).rejects.toMatchObject({ code: "INVALID_INPUT" });
});

test("the eval token takes the usual diet spellings and still refuses an unknown one", async () => {
  for (const diet of ["non veg", "Non-Vegetarian", "nonvegetarian"]) {
    expect((await resolveToken((await createEvalUser({ diet, city: "Pune" })).token))?.profile.diet, diet).toBe("nonveg");
  }
  expect((await resolveToken((await createEvalUser({ diet: "Eggtarian", city: "Pune" })).token))?.profile.diet).toBe("eggetarian");
  await expect(createEvalUser({ diet: "carnivore", city: "Pune" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
});
