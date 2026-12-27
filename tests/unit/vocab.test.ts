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
  expect(normalizeAllergen("constructor")).toEqual(["constructor"]);
  // The singular lookup is guarded too.
  expect(normalizeAllergen("constructors")).toEqual(["constructors"]);
});

test("a blank allergen means no allergen", () => {
  expect(normalizeAllergen("")).toEqual([]);
  expect(normalizeAllergen("   ")).toEqual([]);
});

test("allergen spellings: hyphens and underscores read as spaces, and a plural is found under its singular", () => {
  const cases: [string, string[]][] = [
    ["tree nut", ["tree_nut"]],
    ["tree-nut", ["tree_nut"]],
    ["tree_nut", ["tree_nut"]],
    ["Tree Nuts", ["tree_nut"]],
    ["tree  nuts", ["tree_nut"]],
    ["cashews", ["tree_nut"]],
    ["almonds", ["tree_nut"]],
    ["walnuts", ["tree_nut"]],
    ["pistachio", ["tree_nut"]],
    ["pistachios", ["tree_nut"]],
    ["shell fish", ["shellfish"]],
    ["shell-fish", ["shellfish"]],
    ["prawns", ["shellfish"]],
    ["shrimps", ["shellfish"]],
    ["crabs", ["shellfish"]],
    ["groundnuts", ["peanut"]],
    ["eggs", ["egg"]],
    ["soya", ["soy"]],
  ];
  for (const [input, expected] of cases) expect(normalizeAllergen(input), input).toEqual(expected);
  expect(normalizeAllergen("nut").sort()).toEqual(["peanut", "tree_nut"]);
  // An unknown name keeps its words, spaced, for the dish-name fallback.
  expect(normalizeAllergen("Sesame-Oil")).toEqual(["sesame oil"]);
});

test("diet spellings: veg, non-veg and eggetarian in the ways people write them", () => {
  const cases: [string, string][] = [
    ["veg", "veg"],
    ["Vegetarian", "veg"],
    ["nonveg", "nonveg"],
    ["non veg", "nonveg"],
    ["Non-Veg", "nonveg"],
    ["non_veg", "nonveg"],
    ["non-vegetarian", "nonveg"],
    ["nonvegetarian", "nonveg"],
    ["Non Vegetarian", "nonveg"],
    ["eggetarian", "eggetarian"],
    ["eggitarian", "eggetarian"],
    ["eggtarian", "eggetarian"],
    ["Egg-etarian", "eggetarian"],
    ["jain", "jain"],
  ];
  for (const [input, diet] of cases) expect(normalizeDiet(input), input).toEqual({ diet, impliedAllergens: [] });
  expect(normalizeDiet("pescatarian")).toBeNull();
});
