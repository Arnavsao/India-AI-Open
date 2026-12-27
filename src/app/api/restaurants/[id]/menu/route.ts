import { handle, requireUser } from "@/app/api/_lib/http";
import { effectiveRules } from "@/domain/guardrails";
import { menuFor } from "@/domain/search";

// GET /api/restaurants/<id>/menu: all 25 dishes, each marked allowed or not for this user.
export const GET = handle(async (req, ctx) => {
  const profile = await requireUser(req);
  const { id } = await ctx.params;
  return menuFor(profile, effectiveRules(profile, {}), id);
});
