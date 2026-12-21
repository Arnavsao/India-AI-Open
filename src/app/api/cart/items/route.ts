import { handle, readJson, requireUser } from "@/app/api/_lib/http";
import { addToCart } from "@/services/cart";

// POST /api/cart/items with { dish_id, quantity }: adds the dish and returns the whole cart.
export const POST = handle(async (req) => {
  const profile = await requireUser(req);
  const body = await readJson(req);
  // A missing or null quantity both mean the default, 1. addToCart checks the types; the casts only tell TypeScript.
  return addToCart(profile, body.dish_id as string, (body.quantity ?? undefined) as number | undefined);
});
