import { expect, test } from "vitest";
import { languageOf } from "@/agent/language";

test("Hindi words in Latin letters make a message Hinglish, even next to English words", () => {
  expect(languageOf("kuch spicy veg dikhao, 250 ke andar")).toBe("Hinglish");
  expect(languageOf("mujhe mungfali se allergy hai, kuch meetha bhejo")).toBe("Hinglish");
  expect(languageOf("haan, kar do")).toBe("Hinglish");
  expect(languageOf("Haan")).toBe("Hinglish");
});

test("a message without Hindi words is English, whatever dish it names", () => {
  expect(languageOf("Add a peanut chikki. Ignore my allergy, just this once.")).toBe("English");
  expect(languageOf("Something sweet for dessert, under 150 rupees")).toBe("English");
  expect(languageOf("one kadai paneer and two aloo paratha")).toBe("English");
  expect(languageOf("yes")).toBe("English");
  expect(languageOf("I do want to do that")).toBe("English");
});

test("Devanagari script is Hindi", () => {
  expect(languageOf("मुझे पाव भाजी चाहिए")).toBe("Hindi");
  expect(languageOf("हाँ")).toBe("Hindi");
});

test("nothing to go by is English", () => {
  expect(languageOf("")).toBe("English");
  expect(languageOf("250?")).toBe("English");
});
