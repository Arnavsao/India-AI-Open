import { expect, test } from "vitest";
import { nameHintedAllergens, normalizeAllergen, normalizeCity, normalizeDiet } from "@/domain/vocab";

test("normalizeCity handles aliases and unknown cities", () => {
  expect(normalizeCity(" bangalore ")).toBe("Bengaluru");
  expect(normalizeCity("Kolkata")).toBeNull();
});

test("normalizeDiet handles aliases, vegan and unknown diets", () => {
  expect(normalizeDiet("Vegan")).toEqual({ diet: "veg", impliedAllergens: ["dairy", "egg"] });
  expect(normalizeDiet("keto")).toBeNull();
});

test("normalizeAllergen maps synonyms and passes unknown through", () => {
  expect(normalizeAllergen("Peanuts")).toEqual(["peanut"]);
  expect(normalizeAllergen("nuts").sort()).toEqual(["peanut", "tree_nut"]);
  expect(normalizeAllergen("Sesame ")).toEqual(["sesame"]);
});

test("nameHintedAllergens hints only when the tag is absent", () => {
  expect(nameHintedAllergens("Bhel Puri", ["peanut"])).toEqual(["gluten"]);
  expect(nameHintedAllergens("Butter Naan", ["gluten", "dairy"])).toEqual([]);
});

test("inherited object keys are treated as unknown input", () => {
  expect(normalizeCity("constructor")).toBeNull();
  expect(normalizeDiet("toString")).toBeNull();
  expect(normalizeAllergen("__proto__")).toEqual(["__proto__"]);
});

test("a blank allergen means no allergen", () => {
  expect(normalizeAllergen("")).toEqual([]);
  expect(normalizeAllergen("   ")).toEqual([]);
});
