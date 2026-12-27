import { handle, requireUser } from "@/app/api/_lib/http";
import { suggestionsFor } from "@/services/suggestions";

// GET /api/suggestions: up to four starter ideas for the chat.
export const GET = handle(async (req) => ({ suggestions: await suggestionsFor(await requireUser(req)) }));
