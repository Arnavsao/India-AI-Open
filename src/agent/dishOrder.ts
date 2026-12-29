interface Named {
  dish: { name: string };
  restaurant: { name: string };
}

// How many dishes of a search the app shows as cards.
export const MAX_SHOWN = 12;

// Puts the dishes Genie names in its reply first, in the order it names them, so the cards match the words.
// The search lists dishes restaurant by restaurant, and Genie usually recommends one from each.
export function namedFirst<T extends Named>(found: T[], reply: string): T[] {
  const text = reply.toLowerCase();
  const names = found.map((f) => f.dish.name.toLowerCase());

  // Where the reply names each dish, or -1. "Pav Bhaji (Large)" in the reply names that dish, not "Pav Bhaji".
  const places = found.map((f, i) => {
    const at = text.indexOf(names[i]);
    if (at < 0) return -1;
    const partOfLonger = names.some((other) => other.length > names[i].length && other.startsWith(names[i]) && text.startsWith(other, at));
    if (partOfLonger) return -1;
    // Two restaurants can sell a dish of the same name: the one whose restaurant the reply names goes first.
    return text.includes(f.restaurant.name.toLowerCase()) ? at : at + 0.5;
  });

  const order = found.map((_, i) => i);
  const named = order.filter((i) => places[i] >= 0).sort((a, b) => places[a] - places[b] || a - b);
  const others = order.filter((i) => places[i] < 0);
  return [...named, ...others].map((i) => found[i]);
}
