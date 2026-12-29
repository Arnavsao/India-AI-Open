import { describe, expect, it } from "vitest";
import { namedFirst } from "@/agent/dishOrder";

const found = (dish: string, price: number, restaurant: string) => ({ dish: { name: dish, price }, restaurant: { name: restaurant } });
const names = (list: ReturnType<typeof found>[]) => list.map((f) => `${f.dish.name} @ ${f.restaurant.name}`);

describe("namedFirst", () => {
  // The order a real search returned them in: restaurant by restaurant.
  const cards = [
    found("Pav Bhaji (Special)", 138, "Urban Junction 109"),
    found("Pani Puri (Regular)", 92, "Urban Junction 109"),
    found("Pav Bhaji (Regular)", 92, "Urban Junction 109"),
    found("Schezwan Fried Rice", 228, "Royal Co 19"),
    found("Schezwan Fried Rice (Special)", 228, "Royal Co 19"),
    found("Kadai Paneer (Combo)", 184, "Chaat House 49"),
    found("Pav Bhaji (Large)", 114, "Royal Darbar 61"),
    found("Pav Bhaji", 143, "Royal Darbar 61"),
  ];

  it("puts the dishes the reply names first, in the order it names them", () => {
    const reply = "Kadai Paneer (Combo) at Chaat House 49, ₹184. Schezwan Fried Rice at Royal Co 19 is the hottest.";
    expect(names(namedFirst(cards, reply)).slice(0, 3)).toEqual([
      "Kadai Paneer (Combo) @ Chaat House 49", "Schezwan Fried Rice @ Royal Co 19", "Pav Bhaji (Special) @ Urban Junction 109",
    ]);
  });

  it("follows a reply that writes the names loosely, as Genie really did", () => {
    const reply = "Bengaluru mein ₹250 ke andar kuch spicy veg options ye hain. Kadai Paneer (Chaat House 49, ₹184, rating 4.9) aur " +
      "Pav Bhaji Large (Royal Darbar 61, ₹114, rating 4.9) sabse achhe lag rahe hain. Schezwan Fried Rice (Royal Co 19, ₹228) bhi bahut spicy hai.";
    expect(names(namedFirst(cards, reply)).slice(0, 4)).toEqual([
      "Kadai Paneer (Combo) @ Chaat House 49", "Pav Bhaji (Large) @ Royal Darbar 61", "Schezwan Fried Rice @ Royal Co 19",
      "Pav Bhaji (Special) @ Urban Junction 109",
    ]);
  });

  it("keeps the order of the reply when it names the same dish from two restaurants with another in between", () => {
    const reply = "Royal Darbar 61 ka Pav Bhaji (Large) ₹114 mein, Chaat House 49 ka Kadai Paneer (Combo) ₹184 mein, aur Urban Junction 109 ka Pav Bhaji (Special) ₹138 mein.";
    expect(names(namedFirst(cards, reply)).slice(0, 3)).toEqual([
      "Pav Bhaji (Large) @ Royal Darbar 61", "Kadai Paneer (Combo) @ Chaat House 49", "Pav Bhaji (Special) @ Urban Junction 109",
    ]);
  });

  it("names one size of a dish per restaurant: the size written out, else the one whose price is given", () => {
    expect(names(namedFirst(cards, "Pav Bhaji from Royal Darbar 61 for ₹143 is filling."))[0]).toBe("Pav Bhaji @ Royal Darbar 61");
    expect(names(namedFirst(cards, "Pav Bhaji (Large) at Royal Darbar 61 is ₹114."))[1]).toBe("Pav Bhaji (Special) @ Urban Junction 109");
  });

  it("when several restaurants sell the dish, takes the restaurant the reply names, else the one whose price it gives", () => {
    expect(names(namedFirst(cards, "The Pav Bhaji at Royal Darbar 61 is the better one."))[0]).toBe("Pav Bhaji (Large) @ Royal Darbar 61");
    expect(names(namedFirst(cards, "Pav Bhaji for ₹138 is a good pick."))[0]).toBe("Pav Bhaji (Special) @ Urban Junction 109");
  });

  it("matches whole words only", () => {
    const two = [found("Idli", 60, "Dosa Junction 97"), found("Rice", 80, "Green Cafe 103")];
    expect(namedFirst(two, "Try the fried rice idlis elsewhere, or the Rice here.")[0]).toBe(two[1]);
  });

  it("changes nothing when the reply names no dish", () => {
    expect(namedFirst(cards, "")).toEqual(cards);
    expect(namedFirst(cards, "Which one would you like?")).toEqual(cards);
  });
});
