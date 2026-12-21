import { handle, requireUser } from "@/app/api/_lib/http";
import { previewOrder } from "@/services/orders";

// POST /api/orders/preview: the order summary and a confirmation_id valid for 5 minutes. Needs no body.
export const POST = handle(async (req) => previewOrder(await requireUser(req)));
