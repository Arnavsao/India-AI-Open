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
  return CITY_ALIASES[input.trim().toLowerCase()] ?? null;
}

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  shakahari: "veg",
  jain: "jain",
  eggetarian: "eggetarian",
  eggitarian: "eggetarian",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  non_veg: "nonveg",
  "non vegetarian": "nonveg",
};

export function normalizeDiet(input: string): { diet: Diet; impliedAllergens: Allergen[] } | null {
  const key = input.trim().toLowerCase();
  // Vegan is vegetarian plus no dairy and no egg.
  if (key === "vegan") return { diet: "veg", impliedAllergens: ["dairy", "egg"] };
  const diet = DIET_ALIASES[key];
  return diet ? { diet, impliedAllergens: [] } : null;
}

const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  mungfali: ["peanut"],
  nuts: ["peanut", "tree_nut"],
  "tree nuts": ["tree_nut"],
  treenut: ["tree_nut"],
  tree_nut: ["tree_nut"],
  cashew: ["tree_nut"],
  almond: ["tree_nut"],
  badam: ["tree_nut"],
  kaju: ["tree_nut"],
  walnut: ["tree_nut"],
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
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
  jhinga: ["shellfish"],
  egg: ["egg"],
  eggs: ["egg"],
  anda: ["egg"],
  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  tofu: ["soy"],
};

export function normalizeAllergen(input: string): string[] {
  const key = input.trim().toLowerCase();
  return ALLERGEN_SYNONYMS[key] ?? [key];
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
