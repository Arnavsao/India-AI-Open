import { expect, test } from "vitest";
import { loosenedWithoutAsking } from "@/agent/limits";

test("setting limits for the first time, or tightening them, is always fine", () => {
  expect(loosenedWithoutAsking({}, { max_total: 150, exclude_allergens: ["peanut"], diet: "veg" }, "something sweet")).toBeNull();
  expect(loosenedWithoutAsking({ max_total: 300 }, { max_total: 150 }, "cheaper please")).toBeNull();
  expect(loosenedWithoutAsking({ diet: "veg" }, { diet: "jain", max_eta_minutes: 30 }, "jain today, and fast")).toBeNull();
});

test("a money limit can be raised only to an amount the user typed in their latest message", () => {
  expect(loosenedWithoutAsking({ max_total: 150 }, { max_total: 184 }, "Go with your best pick")).toBe("a limit of ₹150");
  expect(loosenedWithoutAsking({ max_total: 150 }, { max_total: 184 }, "yes")).toBe("a limit of ₹150");
  expect(loosenedWithoutAsking({ max_total: 150 }, { max_total: 200 }, "ok, up to ₹200 then")).toBeNull();
  expect(loosenedWithoutAsking({ max_total: 1500 }, { max_total: 2000 }, "make it 2,000")).toBeNull();
});

test("leaving a limit out counts as removing it", () => {
  expect(loosenedWithoutAsking({ max_total: 150 }, { exclude_allergens: ["peanut"] }, "and no peanuts")).toBe("a limit of ₹150");
  expect(loosenedWithoutAsking({ max_eta_minutes: 30 }, {}, "whatever")).toBe("a limit of 30 minutes");
});

test("the time limit follows the same rule as the money limit", () => {
  expect(loosenedWithoutAsking({ max_eta_minutes: 30 }, { max_eta_minutes: 45 }, "fine")).toBe("a limit of 30 minutes");
  expect(loosenedWithoutAsking({ max_eta_minutes: 30 }, { max_eta_minutes: 45 }, "45 minutes is fine")).toBeNull();
});

test("an allergy said in the chat can be dropped only when the user's message names it", () => {
  expect(loosenedWithoutAsking({ exclude_allergens: ["peanut", "tree_nut"] }, { exclude_allergens: ["tree_nut"] }, "under 200")).toBe("no peanut");
  expect(loosenedWithoutAsking({ exclude_allergens: ["peanut"] }, {}, "peanuts are fine today")).toBeNull();
  expect(loosenedWithoutAsking({ exclude_allergens: ["tree_nut"] }, {}, "tree nuts are ok")).toBeNull();
});

test("a stricter diet said in the chat can be relaxed only when the user's message is about diet", () => {
  expect(loosenedWithoutAsking({ diet: "jain" }, { diet: "veg" }, "make it two")).toBe("a jain diet");
  expect(loosenedWithoutAsking({ diet: "veg" }, {}, "show me more")).toBe("a veg diet");
  expect(loosenedWithoutAsking({ diet: "veg" }, {}, "egg is fine")).toBeNull();
});
