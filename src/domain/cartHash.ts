import { createHash } from "node:crypto";

// Binds a confirmation id to one exact cart: same items and address give the same hash.
export function cartHash(
  items: { dish_id: string; quantity: number; price: number }[],
  address: { address_line: string; lat: number; lng: number },
): string {
  // Copy before sorting so the caller's array is not changed; sorting makes order irrelevant.
  const sorted = [...items].sort((a, b) => (a.dish_id < b.dish_id ? -1 : a.dish_id > b.dish_id ? 1 : 0));
  const canonical = JSON.stringify({
    items: sorted.map((i) => ({ dish_id: i.dish_id, quantity: i.quantity, price: i.price })),
    address: { address_line: address.address_line, lat: address.lat, lng: address.lng },
  });
  return createHash("sha256").update(canonical).digest("hex");
}
