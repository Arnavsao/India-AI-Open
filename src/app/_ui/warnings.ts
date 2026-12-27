import type { CartView } from "@/services/cart";

const REMOVED: Record<string, string> = {
  ALLERGEN_BLOCKED: "it has an allergen you avoid",
  DIET_BLOCKED: "it does not fit the diet",
};

// The cart's warning codes, in words. An unknown code is shown in plain lower case rather than hidden.
export function warningTexts(cart: CartView): string[] {
  return cart.warnings.map((code) => {
    if (code === "FAR_FROM_ADDRESS") return "This restaurant is in another city, so delivery takes much longer.";
    if (code === "NAME_SUGGESTS_GLUTEN") return "A dish name suggests gluten, although the menu does not list it.";
    if (code.startsWith("REMOVED:")) return `A dish was removed because ${REMOVED[code.split(":")[2]] ?? "it broke your limits"}.`;
    return code.toLowerCase().replaceAll("_", " ");
  });
}
