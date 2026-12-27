import { handle, requireUser } from "@/app/api/_lib/http";
import { clearCart, getCart } from "@/services/cart";

// GET /api/cart: the cart with its total, ETA, limits and warnings.
export const GET = handle(async (req) => getCart(await requireUser(req)));

// DELETE /api/cart: empties the cart; the limits set with PUT /api/cart/constraints stay.
export const DELETE = handle(async (req) => clearCart(await requireUser(req)));
