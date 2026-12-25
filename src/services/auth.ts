import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { sql } from "@/db/client";
import { DomainError } from "@/domain/errors";
import { DEFAULT_BUDGET, type Profile } from "@/domain/types";
import { CITY_CENTRES } from "@/domain/vocab";
import { clearTokenCache, tokenCache, type TokenKind } from "./tokenCache";
import { mergeAllergens, parseAllergenNames, parseBudget, parseCity, parseDiet, parseLat, parseLng, rowToProfile } from "./profile";

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export interface SignupInput {
  email: string;
  password: string;
  name: string;
  diet: string;
  allergens: string[];
  city: string;
  address_line?: string;
  lat?: number;
  lng?: number;
  default_budget?: number;
}

const MIN_PASSWORD_LENGTH = 8;
const CACHE_TTL_MS = 60_000;
const CACHE_MAX_ENTRIES = 500;

// ---- passwords ----

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, hashHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  // timingSafeEqual avoids leaking how many leading bytes matched; it needs equal lengths.
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ---- tokens ----

function newToken(): string {
  return "twg_" + randomBytes(32).toString("base64url");
}

// Only this hash is stored, so a database leak does not leak usable tokens.
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function storeToken(userId: string, kind: TokenKind, label: string | null) {
  const token = newToken();
  const [row] = await sql`
    insert into auth_tokens (user_id, kind, token_hash, label, created_at)
    values (${userId}, ${kind}, ${hashToken(token)}, ${label}, ${new Date()})
    returning id`;
  return { id: row.id as string, token };
}

export { clearTokenCache };

// A live token's user and kind; null for a token that is unknown or revoked.
export async function resolveToken(token: string): Promise<{ profile: Profile; kind: TokenKind } | null> {
  // Skip the database for input that cannot be one of our tokens.
  if (typeof token !== "string" || !token.startsWith("twg_")) return null;
  const hash = hashToken(token);
  const cached = tokenCache.get(hash);
  if (cached && cached.expiresAt > Date.now()) return { profile: cached.profile, kind: cached.kind };

  // A revoked token must never resolve.
  const rows = await sql`
    select u.*, t.kind as token_kind from auth_tokens t join users u on u.id = t.user_id
    where t.token_hash = ${hash} and t.revoked_at is null`;
  if (rows.length === 0) {
    tokenCache.delete(hash);
    return null;
  }
  const profile = rowToProfile(rows[0]);
  const kind = rows[0].token_kind as TokenKind;
  await sql`update auth_tokens set last_used_at = ${new Date()} where token_hash = ${hash}`;

  tokenCache.delete(hash);
  if (tokenCache.size >= CACHE_MAX_ENTRIES) {
    // Maps iterate oldest first, so this drops the oldest entry.
    tokenCache.delete(tokenCache.keys().next().value as string);
  }
  tokenCache.set(hash, { profile, kind, expiresAt: Date.now() + CACHE_TTL_MS });
  return { profile, kind };
}

export async function createApiToken(profile: Profile, label: string): Promise<{ id: string; token: string }> {
  return storeToken(profile.userId, "api", label);
}

export async function listApiTokens(profile: Profile) {
  const rows = await sql`
    select id, label, created_at, last_used_at from auth_tokens
    where user_id = ${profile.userId} and kind = 'api' and revoked_at is null
    order by created_at desc`;
  return rows.map((r) => ({
    id: r.id as string,
    label: r.label as string | null,
    created_at: r.created_at as Date,
    last_used_at: r.last_used_at as Date | null,
  }));
}

export async function revokeToken(profile: Profile, tokenId: string): Promise<void> {
  // The user_id filter stops one user revoking another's token. A malformed id is just "not found".
  if (!/^[0-9a-f-]{36}$/i.test(tokenId)) {
    clearTokenCache();
    return;
  }
  await sql`update auth_tokens set revoked_at = ${new Date()}
    where id = ${tokenId} and user_id = ${profile.userId} and revoked_at is null`;
  clearTokenCache();
}

// Logout: revokes the token that was presented.
export async function revokeTokenValue(token: string): Promise<void> {
  await sql`update auth_tokens set revoked_at = ${new Date()} where token_hash = ${hashToken(token)} and revoked_at is null`;
  clearTokenCache();
}

// ---- signup and login ----

export async function signup(input: SignupInput): Promise<{ profile: Profile; sessionToken: string }> {
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!email.includes("@")) throw new DomainError("INVALID_INPUT", "Enter a valid email address.");
  // Short passwords are too easy to guess.
  if (typeof input.password !== "string" || input.password.length < MIN_PASSWORD_LENGTH) {
    throw new DomainError("INVALID_INPUT", `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const name = String(input.name ?? "").trim();
  if (name === "") throw new DomainError("INVALID_INPUT", "Name is required.");

  const { diet, impliedAllergens } = parseDiet(input.diet);
  const allergens = mergeAllergens(parseAllergenNames(input.allergens), impliedAllergens, true);
  const city = parseCity(input.city);
  const lat = input.lat !== undefined ? parseLat(input.lat) : CITY_CENTRES[city].lat;
  const lng = input.lng !== undefined ? parseLng(input.lng) : CITY_CENTRES[city].lng;
  // The body is untrusted: an address that is not text cannot be delivered to (and has no .trim()).
  if (input.address_line !== undefined && input.address_line !== null && typeof input.address_line !== "string") {
    throw new DomainError("INVALID_INPUT", "address_line must be text.");
  }
  const address_line = input.address_line?.trim() || `${city} city centre`;
  const default_budget = input.default_budget !== undefined ? parseBudget(input.default_budget) : DEFAULT_BUDGET;

  const [existing] = await sql`select 1 from users where email = ${email}`;
  if (existing) throw new DomainError("EMAIL_TAKEN", "That email is already registered.");

  const passwordHash = await hashPassword(input.password);
  let row;
  try {
    [row] = await sql`
      insert into users (email, password_hash, name, diet, allergens, city, address_line, lat, lng, default_budget, created_at)
      values (${email}, ${passwordHash}, ${name}, ${diet}, ${allergens}, ${city}, ${address_line}, ${lat}, ${lng}, ${default_budget}, ${new Date()})
      returning *`;
  } catch (err) {
    // Two signups racing for one email: the unique index catches the loser.
    if ((err as { code?: string }).code === "23505") throw new DomainError("EMAIL_TAKEN", "That email is already registered.");
    throw err;
  }
  const profile = rowToProfile(row);
  const { token } = await storeToken(profile.userId, "session", null);
  return { profile, sessionToken: token };
}

export async function login(email: string, password: string): Promise<{ profile: Profile; sessionToken: string }> {
  const rows = await sql`select * from users where email = ${String(email ?? "").trim().toLowerCase()}`;
  const stored = rows[0]?.password_hash as string | undefined;
  // Unknown email and wrong password give the same error so emails cannot be probed.
  const ok = stored ? await passwordMatches(String(password ?? ""), stored) : false;
  if (!ok) throw new DomainError("INVALID_CREDENTIALS", "Wrong email or password.");
  const profile = rowToProfile(rows[0]);
  const { token } = await storeToken(profile.userId, "session", null);
  return { profile, sessionToken: token };
}

// ---- evaluation users ----

// Makes a throwaway user and returns its bearer token. Input may come from an untrusted JSON body.
export async function createEvalUser(input: {
  diet: string;
  allergens?: unknown;
  city: string;
  budget?: unknown;
}): Promise<{ token: string }> {
  const { diet, impliedAllergens } = parseDiet(input.diet);
  const city = parseCity(input.city);
  // Unknown names are kept, never rejected: the safety filter still matches them against dish names.
  const allergens = mergeAllergens(parseAllergenNames(input.allergens), impliedAllergens, false);
  // A grader may send the budget as text: a whole number written as text ("500") counts as that number.
  const sent = typeof input.budget === "string" && /^\s*\d+\s*$/.test(input.budget) ? Number(input.budget) : input.budget;
  const budget = sent === undefined || sent === null ? DEFAULT_BUDGET : parseBudget(sent);
  const { lat, lng } = CITY_CENTRES[city];

  const [row] = await sql`
    insert into users (name, diet, allergens, city, address_line, lat, lng, default_budget, is_eval, created_at)
    values ('Eval user', ${diet}, ${allergens}, ${city}, ${city + " city centre"}, ${lat}, ${lng}, ${budget}, true, ${new Date()})
    returning id`;
  const { token } = await storeToken(row.id as string, "api", "eval");
  return { token };
}

// ---- rate limiting ----

// Counts requests per key per minute; the window start is computed in JS, not SQL.
export async function checkRateLimit(key: string, limitPerMinute: number): Promise<void> {
  const windowStart = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const [row] = await sql`
    insert into rate_limits (key, window_start, count) values (${key}, ${windowStart}, 1)
    on conflict (key, window_start) do update set count = rate_limits.count + 1
    returning count`;
  if ((row.count as number) > limitPerMinute) {
    throw new DomainError("RATE_LIMITED", "Too many requests. Try again in a minute.");
  }
}
