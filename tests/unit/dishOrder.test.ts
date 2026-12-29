import { describe, expect, it } from "vitest";
import { namedFirst } from "@/app/_ui/dishOrder";

const found = (dish: string, restaurant: string) => ({ dish: { name: dish }, restaurant: { name: restaurant } });
const names = (list: { dish: { name: string }; restaurant: { name: string } }[]) => list.map((f) => `${f.dish.name} @ ${f.restaurant.name}`);

describe("namedFirst", () => {
  const cards = [
    found("Pav Bhaji (Special)", "Urban Junction 109"),
    found("Pani Puri", "Urban Junction 109"),
    found("Schezwan Fried Rice", "Royal Co 19"),
    found("Kadai Paneer (Combo)", "Chaat House 49"),
    found("Pav Bhaji", "Royal Darbar 61"),
    found("Pav Bhaji (Large)", "Royal Darbar 61"),
  ];

  it("puts the dishes the reply names first, in the order it names them", () => {
    const reply = "Kadai Paneer (Combo) at Chaat House 49, ₹184. Schezwan Fried Rice at Royal Co 19 is the hottest.";
    expect(names(namedFirst(cards, reply)).slice(0, 2)).toEqual(["Kadai Paneer (Combo) @ Chaat House 49", "Schezwan Fried Rice @ Royal Co 19"]);
  });

  it("keeps the other dishes after them, in their own order", () => {
    expect(names(namedFirst(cards, "Try the schezwan fried rice."))).toEqual([
      "Schezwan Fried Rice @ Royal Co 19", "Pav Bhaji (Special) @ Urban Junction 109", "Pani Puri @ Urban Junction 109",
      "Kadai Paneer (Combo) @ Chaat House 49", "Pav Bhaji @ Royal Darbar 61", "Pav Bhaji (Large) @ Royal Darbar 61",
    ]);
  });

  it("does not take a longer dish name as a mention of a shorter one", () => {
    expect(names(namedFirst(cards, "Pav Bhaji (Large) at Royal Darbar 61 is ₹114."))[0]).toBe("Pav Bhaji (Large) @ Royal Darbar 61");
    expect(names(namedFirst(cards, "Pav Bhaji (Large) at Royal Darbar 61 is ₹114."))[1]).toBe("Pav Bhaji (Special) @ Urban Junction 109");
  });

  it("when two restaurants sell a dish of the same name, the restaurant the reply names comes first", () => {
    const two = [found("Masala Dosa", "Dosa Junction 97"), found("Masala Dosa", "Green Cafe 103")];
    expect(names(namedFirst(two, "Masala Dosa at Green Cafe 103 is the better one."))[0]).toBe("Masala Dosa @ Green Cafe 103");
  });

  it("changes nothing when the reply names no dish", () => {
    expect(namedFirst(cards, "")).toEqual(cards);
    expect(namedFirst(cards, "Which one would you like?")).toEqual(cards);
  });
});
