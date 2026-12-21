import { handle, requireUser } from "@/app/api/_lib/http";
import { trackOrder } from "@/services/orders";

// GET /api/orders/<id>: the order's status, timeline and minutes left.
export const GET = handle(async (req, ctx) => {
  const profile = await requireUser(req);
  const { id } = await ctx.params;
  return trackOrder(profile, id);
});
