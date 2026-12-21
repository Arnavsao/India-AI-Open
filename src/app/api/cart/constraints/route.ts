import { handle, readJson, requireUser } from "@/app/api/_lib/http";
import type { Constraints } from "@/domain/types";
import { setConstraints } from "@/services/cart";

// PUT /api/cart/constraints with { max_total, max_eta_minutes, exclude_allergens, diet }: replaces every
// earlier limit; dishes the new limits forbid leave the cart. Returns the cart.
export const PUT = handle(async (req) => {
  const profile = await requireUser(req);
  const body = await readJson(req);
  // setConstraints checks each field (null means unset); the casts only tell TypeScript the shape.
  return setConstraints(profile, {
    max_total: body.max_total as number | undefined,
    max_eta_minutes: body.max_eta_minutes as number | undefined,
    exclude_allergens: body.exclude_allergens as string[] | undefined,
    diet: body.diet as Constraints["diet"],
  });
});
