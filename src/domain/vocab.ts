import type { Allergen, City, Diet, Point } from "./types";

export const CITY_CENTRES: Record<City, Point> = {
  Bengaluru: { lat: 12.968, lng: 77.5871 },
  Mumbai: { lat: 19.059, lng: 72.8782 },
  Delhi: { lat: 28.6225, lng: 77.2146 },
  Hyderabad: { lat: 17.3892, lng: 78.4804 },
  Chennai: { lat: 13.0689, lng: 80.2747 },
  Pune: { lat: 18.5116, lng: 73.8745 },
};

const CITY_ALIASES: Record<string, City> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  ncr: "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  poona: "Pune",
};

export function normalizeCity(input: string): City | null {
  const key = input.trim().toLowerCase();
  // hasOwn so keys like "constructor" are not found on Object.prototype.
  return Object.hasOwn(CITY_ALIASES, key) ? CITY_ALIASES[key] : null;
}

// Keys are written without spaces, hyphens or underscores: normalizeDiet removes them from the input,
// so "Non-Veg", "non veg" and "non_veg" all become "nonveg".
const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  shakahari: "veg",
  jain: "jain",
  eggetarian: "eggetarian",
  eggitarian: "eggetarian",
  eggtarian: "eggetarian",
  nonveg: "nonveg",
  nonvegetarian: "nonveg",
};

export function normalizeDiet(input: string): { diet: Diet; impliedAllergens: Allergen[] } | null {
  const key = input.toLowerCase().replace(/[-_\s]/g, "");
  // Vegan is vegetarian plus no dairy and no egg.
  if (key === "vegan") return { diet: "veg", impliedAllergens: ["dairy", "egg"] };
  // hasOwn so keys like "toString" are not found on Object.prototype.
  if (!Object.hasOwn(DIET_ALIASES, key)) return null;
  return { diet: DIET_ALIASES[key], impliedAllergens: [] };
}

// Each name once, in the singular, with "-" and "_" written as a space: normalizeAllergen finds
// "Tree-Nuts" under "tree nut". The values are the seven canonical allergens.
const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  peanut: ["peanut"],
  groundnut: ["peanut"],
  mungfali: ["peanut"],
  // "Nuts" in everyday speech means both kinds, so it blocks both.
  nut: ["peanut", "tree_nut"],
  "tree nut": ["tree_nut"],
  treenut: ["tree_nut"],
  cashew: ["tree_nut"],
  almond: ["tree_nut"],
  badam: ["tree_nut"],
  kaju: ["tree_nut"],
  walnut: ["tree_nut"],
  pistachio: ["tree_nut"],
  pista: ["tree_nut"],
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  paneer: ["dairy"],
  cheese: ["dairy"],
  doodh: ["dairy"],
  dahi: ["dairy"],
  curd: ["dairy"],
  gluten: ["gluten"],
  wheat: ["gluten"],
  maida: ["gluten"],
  atta: ["gluten"],
  shellfish: ["shellfish"],
  "shell fish": ["shellfish"],
  prawn: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
  jhinga: ["shellfish"],
  egg: ["egg"],
  anda: ["egg"],
  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  tofu: ["soy"],
};

export function normalizeAllergen(input: string): string[] {
  // "Tree-Nut", "tree_nut" and "tree  nut" are one spelling: lower case, "-" and "_" as spaces, single spaces.
  const key = input.toLowerCase().replace(/[-_\s]+/g, " ").trim();
  // A blank allergen would match every dish name later, so treat it as no allergen.
  if (key === "") return [];
  // hasOwn so keys like "constructor" are not found on Object.prototype.
  if (Object.hasOwn(ALLERGEN_SYNONYMS, key)) return ALLERGEN_SYNONYMS[key];
  // A plural is found under its singular: "cashews", "prawns", "tree nuts".
  const singular = key.endsWith("s") ? key.slice(0, -1) : key;
  if (Object.hasOwn(ALLERGEN_SYNONYMS, singular)) return ALLERGEN_SYNONYMS[singular];
  // Unknown names are kept, so the safety filter can still match them against dish names.
  return [key];
}

// Only gluten matters in this dataset: dish names that imply wheat.
const GLUTEN_NAME_HINTS = ["naan", "roti", "paratha", "noodle", "bread", "pav", "puri", "samosa", "kulcha"];

export function nameHintedAllergens(dishName: string, tags: string[]): Allergen[] {
  const name = dishName.toLowerCase();
  const hints: Allergen[] = [];
  const nameHasGlutenHint = GLUTEN_NAME_HINTS.some((hint) => name.includes(hint));
  // Only hint when the dish's own tags do not already say gluten.
  if (nameHasGlutenHint && !tags.includes("gluten")) hints.push("gluten");
  return hints;
}
