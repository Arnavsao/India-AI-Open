import { handle, readJson, requireUser } from "@/app/api/_lib/http";
import { updateCartItem } from "@/services/cart";

// PATCH /api/cart/items/<dishId> with { quantity }: sets the quantity (0 removes the dish); returns the cart.
export const PATCH = handle(async (req, ctx) => {
  const profile = await requireUser(req);
  const { dishId } = await ctx.params;
  const body = await readJson(req);
  // updateCartItem refuses a quantity that is not a whole number; the cast only tells TypeScript.
  return updateCartItem(profile, dishId, body.quantity as number);
});
