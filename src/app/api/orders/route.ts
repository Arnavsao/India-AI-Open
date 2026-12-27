import { handle, readJson, requireUser } from "@/app/api/_lib/http";
import { listOrders, placeOrder } from "@/services/orders";

// POST /api/orders with { confirmation_id, second_confirmation }: places the previewed order.
export const POST = handle(async (req) => {
  const profile = await requireUser(req);
  const body = await readJson(req);
  // placeOrder refuses an id that is not a string, and only an explicit true counts as the second yes.
  return placeOrder(profile, body.confirmation_id as string, body.second_confirmation as boolean | undefined);
});

// GET /api/orders?limit=10: the user's orders, newest first.
export const GET = handle(async (req) => {
  const profile = await requireUser(req);
  const limit = new URL(req.url).searchParams.get("limit");
  // listOrders treats a limit that is not a positive whole number (NaN included) as the default.
  return { orders: await listOrders(profile, limit === null ? undefined : Number(limit)) };
});
