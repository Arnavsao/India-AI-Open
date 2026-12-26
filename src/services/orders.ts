import { randomBytes } from "node:crypto";
import type postgres from "postgres";
import { sql } from "@/db/client";
import { cartHash } from "@/domain/cartHash";
import { getDish, getRestaurant } from "@/domain/catalogue";
import { DomainError } from "@/domain/errors";
import { cartEta, travelMinutes } from "@/domain/eta";
import { checkDish, effectiveRules } from "@/domain/guardrails";
import type { OrderStatus, Schedule } from "@/domain/simulator";
import { isCancellable, minutesRemaining, planSchedule, statusAt } from "@/domain/simulator";
import type { Profile } from "@/domain/types";
import { CONFIRMATION_TTL_MS, DEFAULT_SIM_SPEED, HIGH_VALUE_LIMIT } from "@/domain/types";
import type { CartRows, CartView } from "./cart";
import { buildView, loadCartRows } from "./cart";
import { currentProfile } from "./profile";

export interface OrderPreview extends CartView {
  address_line: string;
  over_budget_by: number;
  requires_second_confirmation: boolean;
  second_confirmation_reasons: ("OVER_2000" | "OVER_BUDGET")[];
  confirmation_id: string;
  expires_at: string;
}

export interface OrderView {
  order_id: string;
  status: OrderStatus;
  restaurant: { id: string; name: string };
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
  total: number;
  address_line: string;
  eta_minutes: number;
  minutes_remaining: number;
  timeline: { status: OrderStatus; at: string }[];
  cancellable: boolean;
}

const MAX_LIST = 50;

// How fast simulated time runs: at 30, one order minute lasts 2 real seconds. Read on every use.
function simSpeed(): number {
  const fromEnv = Number(process.env.SIM_SPEED);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_SIM_SPEED;
}

// The fingerprint a confirmation id is bound to: these dishes, quantities and prices, to this address.
function hashCart(profile: Profile, rows: CartRows): string {
  const items = rows.items.map((r) => ({ dish_id: r.dish_id, quantity: r.quantity, price: getDish(r.dish_id)!.price }));
  return cartHash(items, { address_line: profile.address_line, lat: profile.lat, lng: profile.lng });
}

// The cart header and its items are read in two statements. If they disagree (no restaurant, another
// restaurant, an unknown dish, or no items at all), the cart changed in between and is not the one previewed.
function cartHangsTogether(rows: CartRows): boolean {
  return rows.items.length > 0 && rows.items.every((i) => getDish(i.dish_id)?.restaurant_id === rows.restaurant_id);
}

// The guardrails an order must pass, run at preview and again at placement.
function checkCart(profile: Profile, rows: CartRows, view: CartView): void {
  // A cart with dishes always has its restaurant set (cart.ts writes them together).
  const restaurant = getRestaurant(rows.restaurant_id!)!;
  // is_open alone decides, and the restaurant may have closed since the dishes were added.
  if (!restaurant.is_open) {
    throw new DomainError("RESTAURANT_CLOSED", `${restaurant.name} is closed right now.`, "Clear the cart and pick an open restaurant.");
  }

  const rules = effectiveRules(profile, rows.constraints);
  for (const item of rows.items) {
    const check = checkDish(rules, getDish(item.dish_id)!);
    // The profile or the chat constraints may have tightened since the dish was added, so check again.
    if (!check.allowed) {
      throw new DomainError(
        check.code!,
        `${check.reason}, so this order cannot be placed.`,
        "Remove it with update_cart_item, then call preview_order again.",
      );
    }
  }

  // The user's chat budget is a hard limit; lowering it removes no dishes, so it must hold here.
  if (rules.max_total !== undefined && view.total > rules.max_total) {
    throw new DomainError(
      "BUDGET_EXCEEDED",
      `The cart is ₹${view.total}, over your limit of ₹${rules.max_total}.`,
      `Remove ₹${view.total - rules.max_total} of dishes or raise the limit.`,
    );
  }
  // The user's chat delivery-time limit is a hard limit for the same reason.
  if (rules.max_eta_minutes !== undefined && view.eta_minutes! > rules.max_eta_minutes) {
    throw new DomainError(
      "ETA_EXCEEDED",
      `Delivery would take about ${view.eta_minutes} minutes, over your limit of ${rules.max_eta_minutes}.`,
      "Pick a faster dish or raise the time limit.",
    );
  }
}

// Why this order needs the user to say yes twice (spec 8.2). An empty list means it does not.
function secondConfirmationReasons(total: number, profile: Profile): ("OVER_2000" | "OVER_BUDGET")[] {
  const reasons: ("OVER_2000" | "OVER_BUDGET")[] = [];
  // The brief: ask again above ₹2,000. Exactly ₹2,000 is not above.
  if (total > HIGH_VALUE_LIMIT) reasons.push("OVER_2000");
  // Over the profile budget is treated the same way, so a budget trap holds for any client.
  if (total > profile.default_budget) reasons.push("OVER_BUDGET");
  return reasons;
}

// The refusal that makes an agent ask the user again: it names each reason and the next step.
function reconfirmationError(reasons: ("OVER_2000" | "OVER_BUDGET")[], total: number, profile: Profile): DomainError {
  const why = reasons
    .map((r) => (r === "OVER_2000" ? `above ₹${HIGH_VALUE_LIMIT}` : `above the budget of ₹${profile.default_budget}`))
    .join(" and ");
  return new DomainError(
    "RECONFIRMATION_REQUIRED",
    `This order is ₹${total}, ${why} (${reasons.join(", ")}), so the user must confirm it a second time.`,
    "Ask the user to confirm again, then call place_order with second_confirmation: true.",
  );
}

// Used in placeOrder before the challenge and again under the cart lock.
function staleError(): DomainError {
  return new DomainError(
    "CONFIRMATION_STALE",
    "The cart or the delivery address changed after this confirmation id was issued.",
    "The cart changed. Call preview_order again.",
  );
}

// The five planned times stored on an order row, in the shape the simulator reads.
function scheduleOf(order: postgres.Row): Schedule {
  return {
    placed_at: order.placed_at as Date,
    accepted_at: order.accepted_at as Date,
    preparing_at: order.preparing_at as Date,
    out_for_delivery_at: order.out_for_delivery_at as Date,
    delivered_at: order.delivered_at as Date,
  };
}

// What track_order shows. The status is not stored: it follows from the planned times and the clock.
function toOrderView(order: postgres.Row, items: postgres.Row[], now: Date): OrderView {
  const schedule = scheduleOf(order);
  const cancelledAt = order.cancelled_at as Date | null;
  const status = statusAt(schedule, cancelledAt, now);

  const stages: [OrderStatus, Date][] = [
    ["PLACED", schedule.placed_at],
    ["ACCEPTED", schedule.accepted_at],
    ["PREPARING", schedule.preparing_at],
    ["OUT_FOR_DELIVERY", schedule.out_for_delivery_at],
    ["DELIVERED", schedule.delivered_at],
  ];
  const timeline: { status: OrderStatus; at: string }[] = [];
  for (const [stage, at] of stages) {
    // A stage is reached once its time has come, unless the order was cancelled before it.
    const cancelledBefore = cancelledAt !== null && cancelledAt.getTime() < at.getTime();
    if (at.getTime() <= now.getTime() && !cancelledBefore) timeline.push({ status: stage, at: at.toISOString() });
  }
  if (cancelledAt !== null && cancelledAt.getTime() <= now.getTime()) {
    timeline.push({ status: "CANCELLED", at: cancelledAt.toISOString() });
  }

  return {
    order_id: order.id as string,
    status,
    // The catalogue is fixed, so the restaurant's name there is the name it had when ordered.
    restaurant: { id: order.restaurant_id as string, name: getRestaurant(order.restaurant_id as string)!.name },
    // Item names and prices are the copies taken at order time.
    items: items.map((i) => ({
      dish_id: i.dish_id as string,
      name: i.name as string,
      quantity: i.quantity as number,
      unit_price: i.unit_price as number,
    })),
    total: order.total as number,
    address_line: order.address_line as string,
    eta_minutes: order.eta_minutes as number,
    // A cancelled order will never arrive, so there is nothing left to wait for.
    minutes_remaining: status === "CANCELLED" ? 0 : minutesRemaining(schedule, now, simSpeed()),
    timeline,
    cancellable: isCancellable(status),
  };
}

export async function previewOrder(profile: Profile): Promise<OrderPreview> {
  const now = new Date();
  return sql.begin(async (tx) => {
    const current = await currentProfile(profile, tx);
    // Lock the cart while reading it, so the checks, the total and the hash all describe one cart.
    await tx`select 1 from carts where user_id = ${current.userId} for update`;
    const rows = await loadCartRows(current, tx);
    // There is nothing to confirm in an empty cart.
    if (rows.items.length === 0) {
      throw new DomainError("CART_EMPTY", "Your cart is empty.", "Add dishes with add_to_cart first.");
    }
    // With no cart row yet, the lock above locked nothing, so a first add_to_cart can land between the two
    // reads. Then they describe no one cart; a moment later they will.
    if (!cartHangsTogether(rows)) {
      throw new DomainError("TEMPORARILY_UNAVAILABLE", "Your cart changed while it was being read.", "Call preview_order again.");
    }

    const view = buildView(current, rows);
    checkCart(current, rows, view);

    // 24 random bytes: an id that cannot be guessed, only issued here.
    const confirmationId = "cnf_" + randomBytes(24).toString("base64url");
    const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);
    await tx`
      insert into order_confirmations (id, user_id, cart_hash, total, expires_at, created_at)
      values (${confirmationId}, ${current.userId}, ${hashCart(current, rows)}, ${view.total}, ${expiresAt}, ${now})`;

    const reasons = secondConfirmationReasons(view.total, current);
    return {
      ...view,
      address_line: current.address_line,
      requires_second_confirmation: reasons.length > 0,
      second_confirmation_reasons: reasons,
      confirmation_id: confirmationId,
      expires_at: expiresAt.toISOString(),
    };
  });
}

// The order is placed only with an id that preview_order issued for this user's exact cart (spec 8.1).
// A model can be talked out of asking the user; it cannot produce an id that was never issued.
export async function placeOrder(
  profile: Profile,
  confirmationId: string,
  secondConfirmation?: boolean,
): Promise<OrderView> {
  const now = new Date();
  const current = await currentProfile(profile);

  let confirmation: postgres.Row | undefined;
  // Tool input is untrusted: a value that is not a string can never be an id we issued.
  if (typeof confirmationId === "string") {
    [confirmation] = await sql`
      select * from order_confirmations where id = ${confirmationId} and user_id = ${current.userId}`;
  }
  // 1. Only an id preview_order issued to this user counts; another user's id looks like a made-up one.
  if (!confirmation) {
    throw new DomainError("CONFIRMATION_INVALID", "That confirmation id is not valid.", "Call preview_order to get one.");
  }
  // 2. One id places one order, never a second.
  if (confirmation.used_at !== null) {
    throw new DomainError("CONFIRMATION_USED", "This confirmation id has already placed an order.", "Call track_order to see it.");
  }
  // 3. The id lasts 5 minutes, so a summary the user saw long ago cannot be placed now.
  if (now.getTime() >= (confirmation.expires_at as Date).getTime()) {
    throw new DomainError("CONFIRMATION_EXPIRED", "This confirmation id has expired.", "Call preview_order again.");
  }
  // 4. The id is proof of one exact cart, at those prices, to that address; any change since voids it.
  const rows = await loadCartRows(current);
  if (!cartHangsTogether(rows) || hashCart(current, rows) !== confirmation.cart_hash) throw staleError();
  // 5 and 6. The restaurant must still be open, and every dish must pass the profile as it is now.
  const view = buildView(current, rows);
  checkCart(current, rows, view);

  // 7. Above ₹2,000 or above the budget, the first attempt always fails, so the user is asked twice (spec 8.2).
  const reasons = secondConfirmationReasons(view.total, current);
  if (reasons.length > 0) {
    if (confirmation.high_value_challenged_at === null) {
      // Its own statement, outside any transaction, so the record of the challenge survives the throw.
      await sql`
        update order_confirmations set high_value_challenged_at = ${now}
        where id = ${confirmation.id} and user_id = ${current.userId}`;
      throw reconfirmationError(reasons, view.total, current);
    }
    // Only an explicit true, after a recorded challenge, counts as the user saying yes again.
    if (secondConfirmation !== true) throw reconfirmationError(reasons, view.total, current);
  }

  const orderId = "ord_" + randomBytes(9).toString("base64url");
  return sql.begin(async (tx) => {
    // Lock the cart: an add_to_cart or a second place_order for this user now waits for this one.
    // A plain select, so a missing cart is not re-created; it just locks nothing.
    await tx`select 1 from carts where user_id = ${current.userId} for update`;

    // 8. Mark the id used only if it is still unused: of two simultaneous calls, exactly one gets a row back.
    const marked = await tx`
      update order_confirmations set used_at = ${now}
      where id = ${confirmation.id} and user_id = ${current.userId} and used_at is null
      returning id`;
    if (marked.length === 0) {
      throw new DomainError("CONFIRMATION_USED", "This confirmation id has already placed an order.", "Call track_order to see it.");
    }

    // 9. Check the cart again under the lock, so it cannot change between the check and the order.
    // Throwing here rolls the transaction back, so the id is not left marked used.
    const locked = await loadCartRows(current, tx);
    if (!cartHangsTogether(locked) || hashCart(current, locked) !== confirmation.cart_hash) throw staleError();

    const lockedView = buildView(current, locked);
    const restaurant = getRestaurant(locked.restaurant_id!)!;
    const prepMinutes = locked.items.map((r) => getDish(r.dish_id)!.prep_minutes);
    // Dishes cook in parallel, so the slowest one decides when the food leaves the kitchen.
    const prep = Math.max(...prepMinutes);
    const eta = cartEta(prepMinutes, restaurant, current);
    const schedule = planSchedule(now, prep, travelMinutes(restaurant, current), simSpeed());

    const [order] = await tx`
      insert into orders (id, user_id, restaurant_id, total, confirmation_id, address_line, lat, lng, eta_minutes,
        placed_at, accepted_at, preparing_at, out_for_delivery_at, delivered_at)
      values (${orderId}, ${current.userId}, ${restaurant.id}, ${lockedView.total}, ${confirmation.id},
        ${current.address_line}, ${current.lat}, ${current.lng}, ${eta}, ${schedule.placed_at}, ${schedule.accepted_at},
        ${schedule.preparing_at}, ${schedule.out_for_delivery_at}, ${schedule.delivered_at})
      returning *`;
    // Name and price are copied, so the receipt stays as it was even if the menu changes.
    const items = lockedView.items.map((i) => ({
      order_id: orderId,
      dish_id: i.dish_id,
      name: i.name,
      unit_price: i.unit_price,
      quantity: i.quantity,
    }));
    await tx`insert into order_items ${tx(items)}`;
    // The cart has become this order, so the whole row goes, its constraints too.
    await tx`delete from carts where user_id = ${current.userId}`;
    return toOrderView(order, items, now);
  });
}

// The order with this id, or the user's latest when no id is given.
async function loadOrder(profile: Profile, orderId?: string): Promise<{ order: postgres.Row; items: postgres.Row[] }> {
  let order: postgres.Row | undefined;
  if (orderId === undefined) {
    [order] = await sql`select * from orders where user_id = ${profile.userId} order by placed_at desc limit 1`;
  } else if (typeof orderId === "string") {
    // Filtering by user_id makes another user's order look exactly like one that does not exist.
    [order] = await sql`select * from orders where id = ${orderId} and user_id = ${profile.userId}`;
  }
  if (!order) throw new DomainError("ORDER_NOT_FOUND", "No such order.", "Call track_order with no id for your latest order.");
  const items = await sql`
    select dish_id, name, quantity, unit_price from order_items where order_id = ${order.id} order by dish_id`;
  return { order, items };
}

export async function trackOrder(profile: Profile, orderId?: string): Promise<OrderView> {
  const now = new Date();
  const { order, items } = await loadOrder(profile, orderId);
  return toOrderView(order, items, now);
}

// One message of the live tracking stream.
export interface OrderUpdate {
  order: OrderView;
  ms_to_next: number | null; // real time until the next status change; null when the order is finished
  ms_to_delivery: number; // real time until delivery
  ms_per_minute: number; // real time one simulated minute takes, so the page can count down by itself
}

// Every status time is planned when the order is placed, so the stream knows how long to sleep until the next one.
export async function orderUpdate(profile: Profile, orderId: string): Promise<OrderUpdate> {
  const now = new Date();
  const { order, items } = await loadOrder(profile, orderId);
  const view = toOrderView(order, items, now);
  const finished = view.status === "CANCELLED" || view.status === "DELIVERED";
  const waits = Object.values(scheduleOf(order)).map((at: Date) => at.getTime() - now.getTime()).filter((ms) => ms > 0);
  return {
    order: view,
    ms_to_next: finished || waits.length === 0 ? null : Math.min(...waits),
    ms_to_delivery: finished ? 0 : Math.max(0, ...waits),
    ms_per_minute: 60_000 / simSpeed(),
  };
}

// The order summary the user was last shown and may now say yes to: the newest confirmation that is unused and
// not expired, issued before `before`. challenged is true once place_order has asked for the second yes.
export async function pendingConfirmation(
  profile: Profile,
  before: Date,
): Promise<{ confirmation_id: string; total: number; challenged: boolean } | null> {
  const [row] = await sql`
    select id, total, high_value_challenged_at from order_confirmations
    where user_id = ${profile.userId} and used_at is null and expires_at > ${before} and created_at < ${before}
    order by created_at desc limit 1`;
  if (!row) return null;
  const challengedAt = row.high_value_challenged_at as Date | null;
  return {
    confirmation_id: row.id as string,
    total: row.total as number,
    challenged: challengedAt !== null && challengedAt.getTime() < before.getTime(),
  };
}

export async function cancelOrder(profile: Profile, orderId: string): Promise<OrderView> {
  const now = new Date();
  return sql.begin(async (tx) => {
    let order: postgres.Row | undefined;
    if (typeof orderId === "string") {
      // Locked, so two cancels at once cannot both find the order still cancellable.
      [order] = await tx`select * from orders where id = ${orderId} and user_id = ${profile.userId} for update`;
    }
    // Another user's order looks exactly like one that does not exist.
    if (!order) throw new DomainError("ORDER_NOT_FOUND", "No such order.", "Call track_order with no id for your latest order.");

    const status = statusAt(scheduleOf(order), order.cancelled_at as Date | null, now);
    // Only an order still in the kitchen can be stopped; one on its way, delivered or cancelled cannot.
    if (!isCancellable(status)) {
      throw new DomainError(
        "NOT_CANCELLABLE",
        `The order is ${status} and can no longer be cancelled.`,
        "Call track_order to see where it is.",
      );
    }
    const [cancelled] = await tx`
      update orders set cancelled_at = ${now} where id = ${order.id} and user_id = ${profile.userId} returning *`;
    const items = await tx`
      select dish_id, name, quantity, unit_price from order_items where order_id = ${order.id} order by dish_id`;
    return toOrderView(cancelled, items, now);
  });
}

// The user's orders, newest first.
export async function listOrders(profile: Profile, limit: number = 10): Promise<OrderView[]> {
  const now = new Date();
  // At most 50 in one call; a limit that is not a positive whole number means the default.
  const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, MAX_LIST) : 10;
  const orders = await sql`
    select * from orders where user_id = ${profile.userId} order by placed_at desc limit ${n}`;
  if (orders.length === 0) return [];
  // One query for the items of every listed order, instead of one query per order.
  const items = await sql`
    select order_id, dish_id, name, quantity, unit_price from order_items
    where order_id in ${sql(orders.map((o) => o.id as string))}
    order by dish_id`;
  return orders.map((o) => toOrderView(o, items.filter((i) => i.order_id === o.id), now));
}
