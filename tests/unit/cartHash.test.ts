import { expect, test } from "vitest";
import { cartHash } from "../../src/domain/cartHash";

const addr = { address_line: "x", lat: 1, lng: 2 };
const one = [{ dish_id: "D0001", quantity: 2, price: 343 }];

test("item order does not change the hash", () => {
  const first = { dish_id: "D0002", quantity: 1, price: 100 };
  const second = { dish_id: "D0001", quantity: 2, price: 343 };
  const items = [first, second];
  const a = cartHash(items, addr);
  const b = cartHash([second, first], addr);
  expect(a).toBe(b);
  expect(a).toMatch(/^[0-9a-f]{64}$/);
  expect(items[0]).toBe(first); // caller's array is not re-sorted
});

test("a different quantity or address gives a different hash", () => {
  expect(cartHash([{ dish_id: "D0001", quantity: 3, price: 343 }], addr)).not.toBe(cartHash(one, addr));
  expect(cartHash(one, { ...addr, address_line: "y" })).not.toBe(cartHash(one, addr));
});
