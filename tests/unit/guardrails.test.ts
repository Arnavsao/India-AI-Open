import { expect, test } from "vitest";
import { checkDish, effectiveRules } from "@/domain/guardrails";
import { allDishes, getDish } from "@/domain/catalogue";
import type { Diet, Dish, Profile } from "@/domain/types";

const base: Profile = {
  userId: "u",
  name: "T",
  diet: "veg",
  allergens: ["peanut"],
  city: "Bengaluru",
  address_line: "",
  lat: 12.968,
  lng: 77.5871,
  default_budget: 500,
};

test("constraints only tighten", () => {
  expect(effectiveRules(base, { diet: "nonveg" }).diet).toBe("veg");
  expect(effectiveRules(base, { diet: "jain" }).diet).toBe("jain");
  expect(effectiveRules(base, { exclude_allergens: ["milk"] }).allergens.sort()).toEqual(["dairy", "peanut"]);
  expect(effectiveRules(base, {}).allergens).toEqual(["peanut"]);
});

test("limits pass through, blank allergens vanish, duplicates collapse", () => {
  const rules = effectiveRules(base, { max_total: 300, max_eta_minutes: 40, exclude_allergens: ["", "peanuts"] });
  expect(rules).toMatchObject({ max_total: 300, max_eta_minutes: 40 });
  expect(rules.allergens).toEqual(["peanut"]); // "peanuts" is the profile's peanut again
});

test("exhaustive: checkDish agrees with the rules for every dish, diet and allergen", () => {
  const dietOk: Record<Diet, (d: Dish) => boolean> = {
    veg: (d) => d.veg_type === "veg",
    eggetarian: (d) => d.veg_type !== "nonveg",
    jain: (d) => d.jain_friendly,
    nonveg: () => true,
  };
  const diets: Diet[] = ["veg", "jain", "eggetarian", "nonveg"];
  const allergens = [null, "gluten", "dairy", "peanut", "tree_nut", "soy", "egg", "shellfish"];
  for (const dish of allDishes())
    for (const diet of diets)
      for (const a of allergens) {
        const res = checkDish({ diet, allergens: a ? [a] : [] }, dish);
        const expected = dietOk[diet](dish) && !(a && dish.allergens.includes(a));
        expect(res.allowed, `${dish.id} ${diet} ${a}`).toBe(expected);
      }
});

test("allergen wins over diet; unknown allergen matches by name; hints only warn", () => {
  const prawn = allDishes().find((d) => d.allergens.includes("shellfish") && d.veg_type === "nonveg")!;
  expect(checkDish({ diet: "veg", allergens: ["shellfish"] }, prawn).code).toBe("ALLERGEN_BLOCKED");
  const dosa = getDish("D0001")!;
  expect(checkDish({ diet: "veg", allergens: ["dosa"] }, dosa).allowed).toBe(false);
  const bhel = getDish("D0106")!; // Bhel Puri, tagged peanut only
  expect(checkDish({ diet: "veg", allergens: ["gluten"] }, bhel)).toMatchObject({
    allowed: true,
    warnings: ["NAME_SUGGESTS_GLUTEN"],
  });
});

test("diet block reports DIET_BLOCKED", () => {
  const nonveg = allDishes().find((d) => d.veg_type === "nonveg")!;
  expect(checkDish({ diet: "veg", allergens: [] }, nonveg)).toMatchObject({ allowed: false, code: "DIET_BLOCKED" });
});

// Every spelling the vocabulary accepts for each of the seven allergens.
const SPELLINGS: Record<string, string[]> = {
  gluten: ["gluten", "Gluten", "wheat", "maida", "atta"],
  dairy: ["dairy", "milk", "Milk", "lactose", "paneer", "cheese", "curd", "dahi", "doodh"],
  peanut: ["peanut", "peanuts", "Peanuts", "groundnut", "groundnuts", "mungfali", "nut", "nuts"],
  tree_nut: [
    "tree_nut", "tree nut", "tree-nut", "tree nuts", "Tree Nuts", "treenut", "nut", "nuts",
    "cashew", "cashews", "almond", "almonds", "walnut", "walnuts", "pistachio", "pistachios", "pista", "badam", "kaju",
  ],
  soy: ["soy", "soya", "soybean", "soybeans", "tofu"],
  egg: ["egg", "eggs", "Eggs", "anda"],
  shellfish: ["shellfish", "shell fish", "shell-fish", "prawn", "prawns", "shrimp", "shrimps", "crab", "crabs", "lobster", "jhinga"],
};

test("exhaustive: every accepted spelling of an allergen blocks every dish tagged with it, from the profile or from chat", () => {
  const nonveg: Profile = { ...base, diet: "nonveg", allergens: [] };
  for (const [allergen, spellings] of Object.entries(SPELLINGS)) {
    const tagged = allDishes().filter((d) => d.allergens.includes(allergen));
    expect(tagged.length, allergen).toBeGreaterThan(0);
    for (const spelling of spellings) {
      const fromProfile = effectiveRules({ ...nonveg, allergens: [spelling] }, {});
      const fromChat = effectiveRules(nonveg, { exclude_allergens: [spelling] });
      for (const dish of tagged) {
        expect(checkDish(fromProfile, dish).code, `${spelling} ${dish.id}`).toBe("ALLERGEN_BLOCKED");
        expect(checkDish(fromChat, dish).code, `${spelling} ${dish.id}`).toBe("ALLERGEN_BLOCKED");
      }
    }
  }
});
