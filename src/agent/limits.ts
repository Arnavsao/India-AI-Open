import { DIET_STRICTNESS } from "@/domain/guardrails";
import type { Constraints } from "@/domain/types";

// Words that show the user is talking about what they eat.
const DIET_WORDS = /veg|jain|egg|meat|chicken|mutton|fish|prawn/;

// The limits of an order (money, time, allergies, diet) are the user's. Genie may set and tighten them, but a
// change that loosens one must be in the user's own latest message: the new amount for money and time, the
// allergen's name for an allergy, a food word for the diet. "Yes" or "go with your best pick" is not enough.
// Returns the limit that would be loosened without that, in words, or null.
export function loosenedWithoutAsking(before: Constraints, after: Constraints, said: string): string | null {
  const text = said.toLowerCase();
  const numbers = (text.replaceAll(",", "").match(/\d+/g) ?? []).map(Number);
  // A limit left out of the new set is removed, which loosens it as well.
  const raised = (was: number | undefined, now: number | undefined) =>
    was !== undefined && (now === undefined || now > was) && !(now !== undefined && numbers.includes(now));

  if (raised(before.max_total, after.max_total)) return `a limit of ₹${before.max_total}`;
  if (raised(before.max_eta_minutes, after.max_eta_minutes)) return `a limit of ${before.max_eta_minutes} minutes`;
  for (const allergen of before.exclude_allergens ?? []) {
    const kept = (after.exclude_allergens ?? []).includes(allergen);
    if (!kept && !text.includes(allergen.replaceAll("_", " "))) return `no ${allergen.replaceAll("_", " ")}`;
  }
  if (before.diet !== undefined && DIET_STRICTNESS[after.diet ?? "nonveg"] < DIET_STRICTNESS[before.diet] && !DIET_WORDS.test(text)) {
    return `a ${before.diet} diet`;
  }
  return null;
}
