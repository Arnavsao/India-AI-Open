import { handle, requireSession } from "@/app/api/_lib/http";
import { revokeToken } from "@/services/auth";

// DELETE /api/tokens/<id>: revokes one of the user's API tokens. Another user's id changes nothing.
// A signed-in session only.
export const DELETE = handle(async (req, ctx) => {
  const profile = await requireSession(req);
  const { id } = await ctx.params;
  await revokeToken(profile, id);
  return { ok: true };
});
