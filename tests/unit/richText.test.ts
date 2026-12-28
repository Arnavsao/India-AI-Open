import { expect, test } from "vitest";
import { richLines } from "@/app/_ui/richText";

test("plain text is one plain piece per line", () => {
  expect(richLines("Order placed.\nEnjoy!")).toEqual([
    { bullet: false, pieces: [{ text: "Order placed.", bold: false }] },
    { bullet: false, pieces: [{ text: "Enjoy!", bold: false }] },
  ]);
});

test("**bold** becomes a bold piece, without the stars", () => {
  expect(richLines("Try **Sweet Corner 85** (4.6) today")).toEqual([
    { bullet: false, pieces: [{ text: "Try ", bold: false }, { text: "Sweet Corner 85", bold: true }, { text: " (4.6) today", bold: false }] },
  ]);
});

test('a line that starts with "- " is a list item, and can hold bold text', () => {
  expect(richLines("- **Chaat Hub 1**: Idli Sambar at ₹343\n• Medu Vada")).toEqual([
    { bullet: true, pieces: [{ text: "Chaat Hub 1", bold: true }, { text: ": Idli Sambar at ₹343", bold: false }] },
    { bullet: true, pieces: [{ text: "Medu Vada", bold: false }] },
  ]);
});

test("an empty line stays, as the gap between paragraphs", () => {
  expect(richLines("One.\n\nTwo.")[1]).toEqual({ bullet: false, pieces: [] });
});

test("stars that never close are shown as typed, and a minus inside a sentence is not a list", () => {
  expect(richLines("2 ** 3 is 8 - really")).toEqual([{ bullet: false, pieces: [{ text: "2 ** 3 is 8 - really", bold: false }] }]);
});
