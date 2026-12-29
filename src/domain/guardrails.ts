import type { Allergen, Constraints, Diet, Dish, Profile } from "./types";
import { normalizeAllergen } from "./vocab";

export interface Rules {
  diet: Diet;
  allergens: string[];
  max_total?: number;
  max_eta_minutes?: number;
}

export interface DishCheck {
  allowed: boolean;
  code?: "ALLERGEN_BLOCKED" | "DIET_BLOCKED";
  reason?: string;
  warnings: string[];
}

// Least strict first; a higher number is a stricter diet.
export const DIET_STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

// The seven allergens dishes are tagged with. The one list: profile.ts uses it to check new profiles.
export const CANONICAL_ALLERGENS: string[] = ["gluten", "dairy", "peanut", "tree_nut", "soy", "egg", "shellfish"];

// Constraints can only tighten the profile: stricter diet, more allergens, never fewer.
export function effectiveRules(profile: Profile, constraints: Constraints): Rules {
  const diet =
    constraints.diet && DIET_STRICTNESS[constraints.diet] > DIET_STRICTNESS[profile.diet]
      ? constraints.diet
      : profile.diet;
  const raw = [...profile.allergens, ...(constraints.exclude_allergens ?? [])];
  const allergens = [...new Set(raw.flatMap((a) => normalizeAllergen(a)))];
  return { diet, allergens, max_total: constraints.max_total, max_eta_minutes: constraints.max_eta_minutes };
}

export function checkDish(rules: Rules, dish: Dish): DishCheck {
  // The name hint is only a warning: the tags are the source of truth, so it never blocks.
  const warnings = dish.name_hinted_allergens
    .filter((a: Allergen) => rules.allergens.includes(a))
    .map((a) => `NAME_SUGGESTS_${a.toUpperCase()}`);

  const lowerName = dish.name.toLowerCase();
  for (const allergen of rules.allergens) {
    // A tagged allergen must always block: this is the core safety rule.
    const tagged = dish.allergens.includes(allergen);
    // An allergen we have no tag for (e.g. "dosa") is matched on the dish name as a safe fallback.
    const unknownMatch = !CANONICAL_ALLERGENS.includes(allergen) && lowerName.includes(allergen);
    if (tagged || unknownMatch) {
      return {
        allowed: false,
        code: "ALLERGEN_BLOCKED",
        reason: `${dish.name} contains ${allergen}`,
        warnings,
      };
    }
  }

  // Diet is checked after allergens so a dish failing both reports the allergen, the riskier one.
  if (!dietAllows(rules.diet, dish)) {
    return {
      allowed: false,
      code: "DIET_BLOCKED",
      reason: `${dish.name} does not fit a ${rules.diet} diet`,
      warnings,
    };
  }

  return { allowed: true, warnings };
}

function dietAllows(diet: Diet, dish: Dish): boolean {
  // veg: only dishes tagged veg (egg and nonveg are out).
  if (diet === "veg") return dish.veg_type === "veg";
  // eggetarian: veg or egg, but no meat or fish.
  if (diet === "eggetarian") return dish.veg_type === "veg" || dish.veg_type === "egg";
  // jain: only dishes the restaurant marks jain-friendly.
  if (diet === "jain") return dish.jain_friendly;
  // nonveg: anything goes.
  return true;
}
