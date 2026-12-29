import { getDish, getRestaurant } from "@/domain/catalogue";
import type { Profile } from "@/domain/types";
import type { CartView } from "@/services/cart";
import { getCart } from "@/services/cart";
import type { OrderView } from "@/services/orders";
import { listOrders, pendingConfirmation } from "@/services/orders";
import { usuals } from "@/services/profile";
import { MAX_SHOWN, namedFirst } from "./dishOrder";
import { languageOf } from "./language";
import type { GenieMessage, ToolOutput } from "./types";

export type Pending = NonNullable<Awaited<ReturnType<typeof pendingConfirmation>>>;

export interface TurnContext {
  cart: CartView;
  pending: Pending | null;
  latestOrder: OrderView | null;
  usuals: Awaited<ReturnType<typeof usuals>>;
}

// Reads, at the start of every turn, all the state the model needs. The model never has to remember it.
export async function loadContext(profile: Profile, startedAt: Date): Promise<TurnContext> {
  const [cart, pending, orders, favourites] = await Promise.all([
    getCart(profile),
    pendingConfirmation(profile, startedAt),
    listOrders(profile, 1),
    usuals(profile),
  ]);
  return { cart, pending, latestOrder: orders[0] ?? null, usuals: favourites };
}

export function timeInIndia(now: Date): string {
  return now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", hour: "numeric", minute: "2-digit" });
}

function cartLines(cart: CartView): string {
  if (cart.items.length === 0) return "Cart: empty.";
  const items = cart.items.map((i) => `- ${i.dish_id} ${i.name} x${i.quantity}, ₹${i.unit_price} each, spice ${i.spice_level}/5`);
  return `Cart: ${cart.restaurant!.name} (${cart.restaurant!.id}), total ₹${cart.total}, ETA ${cart.eta_minutes} min\n${items.join("\n")}`;
}

function orderLine(order: OrderView | null): string {
  if (!order) return "Latest order: none.";
  const items = order.items.map((i) => `${i.dish_id} ${i.name} x${i.quantity}`).join(", ");
  const left = order.minutes_remaining > 0 ? `, ${order.minutes_remaining} min left` : "";
  return `Latest order: ${order.order_id} from ${order.restaurant.name} (${order.restaurant.id}): ${items}. ${order.status}${left}.`;
}

function pendingLine(pending: Pending | null): string {
  if (!pending) return "Waiting for confirmation: nothing. Call preview_order before any place_order.";
  const how = pending.challenged ? "asked twice, so send second_confirmation: true if the user agrees again" : "summary shown";
  return `Waiting for confirmation: ${pending.confirmation_id}, ₹${pending.total} (${how}).`;
}

// The dishes the user has recently been shown, in the order of the cards, so "the second one" can be resolved.
// Only ids and the reply's words are taken from the browser's copy of the chat; names and prices come from the
// catalogue.
export function dishesShown(messages: GenieMessage[]): string[] {
  for (const message of messages.toReversed()) {
    for (const part of message.parts.toReversed()) {
      if (part.type !== "tool-search_restaurants" || !("output" in part)) continue;
      const data = (part.output as ToolOutput | undefined)?.data as { restaurants?: { matching_dishes?: { id?: unknown }[] }[] } | undefined;
      const ids = (data?.restaurants ?? []).flatMap((r) => r.matching_dishes ?? []).map((d) => String(d.id)).filter((id) => getDish(id));
      if (ids.length === 0) continue;
      // The app shows the dishes this reply named first, so "the second one" has to count in that order too.
      const reply = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
      const shown = ids.map((id) => ({ id, dish: getDish(id)!, restaurant: getRestaurant(getDish(id)!.restaurant_id)! }));
      return namedFirst(shown, reply).slice(0, MAX_SHOWN).map((s) => s.id);
    }
  }
  return [];
}

// latest is the user's newest message: it decides the language of the reply.
export function contextText(profile: Profile, ctx: TurnContext, shown: string[], now: Date, latest: string): string {
  const limits = Object.keys(ctx.cart.constraints).length > 0 ? JSON.stringify(ctx.cart.constraints) : "none";
  const favourites = ctx.usuals.map((u) => `${u.dish_id} ${u.name} from ${u.restaurant_name} (${u.restaurant_id}), ordered ${u.times_ordered}x`);
  const lines = [
    "CONTEXT FOR THIS TURN (from Twiggy, always current)",
    `Time: ${timeInIndia(now)} IST.`,
    `User: ${profile.name}. Diet ${profile.diet}. Allergens: ${profile.allergens.join(", ") || "none"}. ` +
      `City ${profile.city}. Usual budget ₹${profile.default_budget}. Delivers to: ${profile.address_line}.`,
    cartLines(ctx.cart),
    `Limits set for this order: ${limits}.`,
    pendingLine(ctx.pending),
    orderLine(ctx.latestOrder),
    `Usuals: ${favourites.join("; ") || "none yet"}.`,
  ];
  if (shown.length > 0) {
    const dishes = shown.map((id) => {
      const dish = getDish(id)!;
      return `${id} ${dish.name} ₹${dish.price} at ${getRestaurant(dish.restaurant_id)!.name}`;
    });
    lines.push(`Dishes from your last search, in order: ${dishes.join("; ")}.`);
  }
  const language = languageOf(latest);
  const how = { English: "", Hinglish: " (Hindi in Latin letters, the way they wrote it)", Hindi: " (in Devanagari script)" }[language];
  lines.push(`The user's latest message is in ${language}. Reply in ${language}${how}, whatever language the earlier turns were in.`);
  return lines.join("\n");
}
