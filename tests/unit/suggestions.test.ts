import { expect, test, vi } from "vitest";
import { buildSuggestions } from "@/services/suggestions";

// Importing the service builds a database client; nothing here uses it.
vi.stubEnv("DATABASE_URL", "postgres://unused.invalid/x");

const labels = (hour: number, weather: Parameters<typeof buildSuggestions>[2], usual: string | null = null) =>
  buildSuggestions("Pune", hour, weather, usual).map((s) => s.label);

test("the time of day picks the meal", () => {
  expect(labels(8, null)[0]).toBe("Breakfast");
  expect(labels(13, null)[0]).toBe("Lunch");
  expect(labels(17, null)[0]).toBe("Evening snack");
  expect(labels(20, null)[0]).toBe("Dinner");
  for (const hour of [23, 0, 4]) expect(labels(hour, null)[0]).toBe("Late night");
});

test("weather is mentioned only when it matters, and the usual comes first", () => {
  expect(labels(13, { temperature: 26, raining: true })[0]).toBe("Raining in Pune");
  expect(labels(13, { temperature: 36, raining: false })[0]).toBe("36° in Pune");
  expect(labels(13, { temperature: 26, raining: false })[0]).toBe("Lunch");
  expect(labels(13, { temperature: 12, raining: false }, "Pav Bhaji from X")).toEqual(["The usual", "12° in Pune", "Lunch", "Something sweet"]);
});
