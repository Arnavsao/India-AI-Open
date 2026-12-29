import type postgres from "postgres";
import { sql } from "@/db/client";
import { getDish, getRestaurant } from "@/domain/catalogue";
import { DomainError } from "@/domain/errors";
import { cartEta } from "@/domain/eta";
import { checkDish, effectiveRules } from "@/domain/guardrails";
import type { Constraints, Dish, Profile } from "@/domain/types";
import { MAX_QUANTITY } from "@/domain/types";
import { normalizeAllergen, normalizeDiet } from "@/domain/vocab";
import { currentProfile } from "./profile";

export interface CartItemView {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
  warnings: string[];
}

export interface CartView {
  restaurant: { id: string; name: string; is_open: boolean } | null;
  items: CartItemView[];
  total: number;
  eta_minutes: number | null;
  constraints: Constraints;
  within_budget: boolean;
  over_budget_by: number;
  warnings: string[];
}

export interface CartRows {
  restaurant_id: string | null;
  constraints: Constraints;
  items: { dish_id: string; quantity: number }[];
}

// Reads the user's cart straight from the database; a user with no cart row gets an empty one.
export async function loadCartRows(profile: Profile, tx?: postgres.Sql | postgres.TransactionSql): Promise<CartRows> {
  const q = tx ?? sql;
  const [cart] = await q`select restaurant_id, constraints from carts where user_id = ${profile.userId}`;
  const items = await q`
    select dish_id, quantity from cart_items where user_id = ${profile.userId} order by dish_id`;
  return {
    restaurant_id: cart ? cart.restaurant_id : null,
    constraints: cart ? (cart.constraints as Constraints) : {},
    items: items.map((r) => ({ dish_id: r.dish_id as string, quantity: r.quantity as number })),
  };
}

// Turns database rows into the view; names and prices come from the catalogue, never the database.
// Exported so the order preview shows the cart exactly as view_cart does.
export function buildView(profile: Profile, rows: CartRows, extraWarnings: string[] = []): CartView {
  const rules = effectiveRules(profile, rows.constraints);
  const items: CartItemView[] = rows.items.map((row) => {
    const dish = getDish(row.dish_id)!;
    return {
      dish_id: dish.id,
      name: dish.name,
      quantity: row.quantity,
      unit_price: dish.price,
      line_total: dish.price * row.quantity,
      veg_type: dish.veg_type,
      spice_level: dish.spice_level,
      warnings: checkDish(rules, dish).warnings,
    };
  });
  const total = items.reduce((sum, i) => sum + i.line_total, 0);
  const restaurant = rows.restaurant_id ? getRestaurant(rows.restaurant_id) : undefined;

  const warnings: string[] = [];
  if (restaurant && restaurant.city !== profile.city) warnings.push("FAR_FROM_ADDRESS");
  for (const item of items) {
    for (const w of item.warnings) if (!warnings.includes(w)) warnings.push(w);
  }
  warnings.push(...extraWarnings);

  const eta =
    restaurant && items.length > 0
      ? cartEta(
          rows.items.map((r) => getDish(r.dish_id)!.prep_minutes),
          restaurant,
          profile,
        )
      : null;

  return {
    restaurant: restaurant ? { id: restaurant.id, name: restaurant.name, is_open: restaurant.is_open } : null,
    items,
    total,
    eta_minutes: eta,
    constraints: rows.constraints,
    // default_budget never blocks; it only drives these two fields.
    within_budget: total <= profile.default_budget,
    over_budget_by: Math.max(0, total - profile.default_budget),
    warnings,
  };
}

// Creates the cart row if missing, then locks it so two calls for one user run one after the other.
async function lockCart(tx: postgres.TransactionSql, profile: Profile): Promise<void> {
  await tx`
    insert into carts (user_id, updated_at) values (${profile.userId}, ${new Date()})
    on conflict (user_id) do nothing`;
  await tx`select 1 from carts where user_id = ${profile.userId} for update`;
}

// Stamps the cart row after a write; an empty cart has no restaurant.
async function saveCartHeader(tx: postgres.TransactionSql, profile: Profile, restaurantId: string | null): Promise<void> {
  await tx`
    update carts set restaurant_id = ${restaurantId}, updated_at = ${new Date()}
    where user_id = ${profile.userId}`;
}

function sumPrices(lines: { dish: Dish; quantity: number }[]): number {
  return lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0);
}

function linesOf(rows: CartRows): { dish: Dish; quantity: number }[] {
  return rows.items.map((r) => ({ dish: getDish(r.dish_id)!, quantity: r.quantity }));
}

// Throws if the dish breaks the user's allergens or diet, from the profile and the chat constraints together.
function checkAllowed(profile: Profile, constraints: Constraints, dish: Dish): void {
  const check = checkDish(effectiveRules(profile, constraints), dish);
  // A dish the user must not eat never enters the cart, nor grows in it.
  if (!check.allowed) {
    throw new DomainError(
      check.code!,
      `${check.reason}, which is in your ${check.code === "ALLERGEN_BLOCKED" ? "allergens" : "diet rules"}.`,
      "Pick a different dish.",
    );
  }
}

// Throws if the new total passes the budget the user stated in chat.
function checkBudget(constraints: Constraints, currentTotal: number, newTotal: number): void {
  const limit = constraints.max_total;
  // The user's own stated limit is a hard limit, so going over it is refused.
  if (limit !== undefined && newTotal > limit) {
    throw new DomainError(
      "BUDGET_EXCEEDED",
      `This would make the cart ₹${newTotal}, over your limit of ₹${limit}.`,
      `₹${Math.max(0, limit - currentTotal)} left under the limit.`,
    );
  }
}

// Throws if the new cart would arrive later than the user's stated limit.
function checkEta(profile: Profile, constraints: Constraints, restaurantId: string, prepMinutes: number[]): void {
  const limit = constraints.max_eta_minutes;
  if (limit === undefined) return;
  const eta = cartEta(prepMinutes, getRestaurant(restaurantId)!, profile);
  // The user's own delivery-time limit is a hard limit too.
  if (eta > limit) {
    throw new DomainError(
      "ETA_EXCEEDED",
      `Delivery would take about ${eta} minutes, over your limit of ${limit}.`,
      "Pick a faster dish or raise the time limit.",
    );
  }
}

export async function getCart(profile: Profile): Promise<CartView> {
  // The header and the items are two reads. Under "repeatable read" both see the database as it was at the
  // first one, so a write landing between them cannot give items without their restaurant.
  const rows = await sql.begin("isolation level repeatable read", (tx) => loadCartRows(profile, tx));
  return buildView(profile, rows);
}

export async function addToCart(profile: Profile, dishId: string, quantity: number = 1): Promise<CartView> {
  // Tool input is untrusted: only whole numbers from 1 to 50 are real quantities.
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    throw new DomainError("INVALID_QUANTITY", `Quantity must be a whole number from 1 to ${MAX_QUANTITY}.`);
  }
  // Ids come from an outside agent and may not even be strings.
  const dish = typeof dishId === "string" ? getDish(dishId) : undefined;
  // An unknown dish id must never reach the database.
  if (!dish) throw new DomainError("DISH_NOT_FOUND", `No dish with id "${String(dishId)}".`, "Use an id from get_menu.");

  return sql.begin(async (tx) => {
    await lockCart(tx, profile);
    // The checks below must see the user's diet, allergens, address and budget as they are now.
    const current = await currentProfile(profile, tx);
    const rows = await loadCartRows(current, tx);
    const existing = rows.items.find((i) => i.dish_id === dish.id)?.quantity ?? 0;

    // The line itself may not pass 50 either, or a repeated add could get around the cap.
    if (existing + quantity > MAX_QUANTITY) {
      throw new DomainError(
        "INVALID_QUANTITY",
        `The cart already has ${existing} of ${dish.name}; the most allowed per dish is ${MAX_QUANTITY}.`,
      );
    }

    const restaurant = getRestaurant(dish.restaurant_id)!;
    // A closed restaurant takes no orders, whatever its hours say.
    if (!restaurant.is_open) {
      throw new DomainError("RESTAURANT_CLOSED", `${restaurant.name} is closed right now.`, "Pick a dish from an open restaurant.");
    }

    // One order goes to one restaurant, so a cart cannot mix restaurants.
    if (rows.items.length > 0 && rows.restaurant_id !== dish.restaurant_id) {
      throw new DomainError(
        "DIFFERENT_RESTAURANT",
        "Your cart has dishes from another restaurant.",
        "Call clear_cart first.",
      );
    }

    checkAllowed(current, rows.constraints, dish);

    const before = linesOf(rows);
    const after = [...before.filter((l) => l.dish.id !== dish.id), { dish, quantity: existing + quantity }];
    checkBudget(rows.constraints, sumPrices(before), sumPrices(after));
    checkEta(current, rows.constraints, dish.restaurant_id, after.map((l) => l.dish.prep_minutes));

    await tx`
      insert into cart_items (user_id, dish_id, quantity) values (${current.userId}, ${dish.id}, ${existing + quantity})
      on conflict (user_id, dish_id) do update set quantity = excluded.quantity`;
    await saveCartHeader(tx, current, dish.restaurant_id);
    return buildView(current, await loadCartRows(current, tx));
  });
}

export async function updateCartItem(profile: Profile, dishId: string, quantity: number): Promise<CartView> {
  // Tool input is untrusted: 0 removes the dish, otherwise 1 to 50.
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) {
    throw new DomainError("INVALID_QUANTITY", `Quantity must be a whole number from 0 to ${MAX_QUANTITY}.`);
  }
  const dish = typeof dishId === "string" ? getDish(dishId) : undefined;

  return sql.begin(async (tx) => {
    await lockCart(tx, profile);
    // The checks below must see the user's diet, allergens, address and budget as they are now.
    const current = await currentProfile(profile, tx);
    const rows = await loadCartRows(current, tx);
    const line = dish ? rows.items.find((i) => i.dish_id === dish.id) : undefined;
    // Only a dish already in the cart can be changed.
    if (!dish || !line) {
      throw new DomainError("DISH_NOT_FOUND", `That dish is not in your cart.`, "Use add_to_cart to add it.");
    }

    if (quantity === 0) {
      await tx`delete from cart_items where user_id = ${current.userId} and dish_id = ${dish.id}`;
      // Removing the last dish leaves no restaurant on the cart.
      const lastOne = rows.items.length === 1;
      await saveCartHeader(tx, current, lastOne ? null : rows.restaurant_id);
    } else {
      if (quantity > line.quantity) {
        const restaurant = getRestaurant(dish.restaurant_id)!;
        // The restaurant may have closed since the dish was added.
        if (!restaurant.is_open) {
          throw new DomainError("RESTAURANT_CLOSED", `${restaurant.name} is closed right now.`);
        }
        // The profile or the chat constraints may have tightened since the dish was added.
        checkAllowed(current, rows.constraints, dish);
        const before = linesOf(rows);
        const after = before.map((l) => (l.dish.id === dish.id ? { dish, quantity } : l));
        checkBudget(rows.constraints, sumPrices(before), sumPrices(after));
        checkEta(current, rows.constraints, dish.restaurant_id, after.map((l) => l.dish.prep_minutes));
      }
      await tx`
        update cart_items set quantity = ${quantity}
        where user_id = ${current.userId} and dish_id = ${dish.id}`;
      await saveCartHeader(tx, current, rows.restaurant_id);
    }
    return buildView(current, await loadCartRows(current, tx));
  });
}

// Empties the cart but keeps the user's stated constraints: they still apply at the next restaurant.
export async function clearCart(profile: Profile): Promise<CartView> {
  return sql.begin(async (tx) => {
    await lockCart(tx, profile);
    await tx`delete from cart_items where user_id = ${profile.userId}`;
    await saveCartHeader(tx, profile, null);
    return buildView(profile, await loadCartRows(profile, tx));
  });
}

function positiveInteger(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  // A limit of zero, a fraction or a negative number can never be meant.
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new DomainError("INVALID_INPUT", `${field} must be a positive whole number.`);
  }
  return value;
}

// Cleans the constraints an agent sent; null or missing fields mean "unset".
export function cleanConstraints(input: Constraints): Constraints {
  const out: Constraints = {};
  const maxTotal = positiveInteger(input.max_total, "max_total");
  const maxEta = positiveInteger(input.max_eta_minutes, "max_eta_minutes");
  if (maxTotal !== undefined) out.max_total = maxTotal;
  if (maxEta !== undefined) out.max_eta_minutes = maxEta;

  const allergens: string[] = [];
  if (input.exclude_allergens !== undefined && input.exclude_allergens !== null) {
    if (!Array.isArray(input.exclude_allergens) || input.exclude_allergens.some((a) => typeof a !== "string")) {
      throw new DomainError("INVALID_INPUT", "exclude_allergens must be a list of names.");
    }
    for (const a of input.exclude_allergens) allergens.push(...normalizeAllergen(a));
  }
  if (input.diet !== undefined && input.diet !== null) {
    const found = typeof input.diet === "string" ? normalizeDiet(input.diet) : null;
    if (!found) throw new DomainError("INVALID_INPUT", `Unknown diet "${String(input.diet)}".`);
    out.diet = found.diet;
    // "vegan" also means no dairy and no egg.
    allergens.push(...found.impliedAllergens);
  }
  if (allergens.length > 0) out.exclude_allergens = [...new Set(allergens)];
  return out;
}

export async function setConstraints(profile: Profile, constraints: Constraints): Promise<CartView> {
  const cleaned = cleanConstraints(constraints);

  return sql.begin(async (tx) => {
    await lockCart(tx, profile);
    // The dishes are judged against the user's diet and allergens as they are now.
    const current = await currentProfile(profile, tx);
    const rows = await loadCartRows(current, tx);
    const rules = effectiveRules(current, cleaned);

    // Dishes the tighter rules now forbid must leave the cart, and the agent is told which.
    const removed: string[] = [];
    for (const item of rows.items) {
      const check = checkDish(rules, getDish(item.dish_id)!);
      if (!check.allowed) {
        await tx`delete from cart_items where user_id = ${current.userId} and dish_id = ${item.dish_id}`;
        removed.push(`REMOVED:${item.dish_id}:${check.code}`);
      }
    }
    const left = rows.items.length - removed.length;

    await tx`
      update carts set constraints = ${tx.json(cleaned as never)}, restaurant_id = ${left > 0 ? rows.restaurant_id : null},
        updated_at = ${new Date()}
      where user_id = ${current.userId}`;
    return buildView(current, await loadCartRows(current, tx), removed);
  });
}
