import { handle, readJson, requireSession, requireUser } from "@/app/api/_lib/http";
import { createApiToken, listApiTokens } from "@/services/auth";

// GET /api/tokens: the user's live API tokens: id, label and dates, never the token itself.
export const GET = handle(async (req) => ({ tokens: await listApiTokens(await requireUser(req)) }));

// POST /api/tokens with { label }: returns { id, token }. This is the only time the token value is shown.
// A signed-in session only, so a token cannot make more tokens.
export const POST = handle(async (req) => {
  const profile = await requireSession(req);
  const body = await readJson(req);
  const label = typeof body.label === "string" ? body.label.trim() : "";
  return createApiToken(profile, label || "API token");
});
