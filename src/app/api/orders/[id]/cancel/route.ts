import { handle, requireUser } from "@/app/api/_lib/http";
import { cancelOrder } from "@/services/orders";

// POST /api/orders/<id>/cancel: cancels the order while it is still in the kitchen. Needs no body.
export const POST = handle(async (req, ctx) => {
  const profile = await requireUser(req);
  const { id } = await ctx.params;
  return cancelOrder(profile, id);
});
