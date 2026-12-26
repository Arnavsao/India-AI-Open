import { expect, test } from "vitest";
import { isPlainYes } from "@/agent/plainYes";

test("plain ways to agree count, whatever the case or punctuation", () => {
  for (const yes of ["yes", "Yes!", "YES, place it.", "haan", "Haan, kar do", "ok", " confirm ", "हाँ"]) {
    expect(isPlainYes(yes), yes).toBe(true);
  }
});

test("anything with more to it goes to the model", () => {
  for (const other of ["yes but make it two", "yes?no", "no", "", "yes and add naan", "not ok", "don't confirm", "yesterday"]) {
    expect(isPlainYes(other), other).toBe(false);
  }
});
