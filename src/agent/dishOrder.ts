interface Named {
  dish: { name: string; price: number };
  restaurant: { name: string };
}

// How many dishes of a search the app shows as cards.
export const MAX_SHOWN = 12;

// Lower case, with everything but letters, digits and ₹ turned into single spaces: "Pav Bhaji (Large)" and
// "pav bhaji large" become the same words.
const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9₹]+/g, " ").trim();

// Puts the dishes Genie names in its reply first, in the order it names them, so the cards match the words.
// The search lists dishes restaurant by restaurant, and Genie usually recommends one from each. Genie writes
// names loosely ("Pav Bhaji Large", or "Kadai Paneer" for "Kadai Paneer (Combo)"), so a dish is matched by its
// name without the size in brackets, and the restaurant and the price in the reply decide which one is meant.
export function namedFirst<T extends Named>(found: T[], reply: string): T[] {
  const text = ` ${plain(reply)} `;
  const at = (words: string) => text.indexOf(` ${words} `); // whole words only
  const dishes = found.map((f, i) => ({
    i,
    full: plain(f.dish.name),
    base: plain(f.dish.name.replace(/\(.*?\)/g, "")),
    place: plain(f.restaurant.name),
    priced: at(`₹${f.dish.price}`) >= 0,
  }));

  const named: { i: number; dishAt: number; placeAt: number }[] = [];
  for (const base of new Set(dishes.map((d) => d.base))) {
    const dishAt = at(base);
    if (dishAt < 0) continue;
    // Which restaurant's? Those the reply names; failing that, those whose price it gives; failing that, all.
    const all = dishes.filter((d) => d.base === base);
    const byPlace = all.filter((d) => at(d.place) >= 0);
    const byPrice = all.filter((d) => d.priced);
    const meant = byPlace.length > 0 ? byPlace : byPrice.length > 0 ? byPrice : all;
    for (const place of new Set(meant.map((d) => d.place))) {
      // Which size? The one written out, else the one whose price is given, else the first one found.
      const sizes = meant.filter((d) => d.place === place);
      const pick = sizes.find((d) => d.full !== base && at(d.full) >= 0) ?? sizes.find((d) => d.priced) ?? sizes[0];
      // Where this one is named: at its full name if that is written out, else where the dish is first named.
      named.push({ i: pick.i, dishAt: at(pick.full) >= 0 ? at(pick.full) : dishAt, placeAt: at(place) });
    }
  }
  named.sort((a, b) => a.dishAt - b.dishAt || a.placeAt - b.placeAt || a.i - b.i);

  const first = named.map((n) => n.i);
  return [...first, ...dishes.map((d) => d.i).filter((i) => !first.includes(i))].map((i) => found[i]);
}
