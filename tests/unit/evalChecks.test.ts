import { expect, test } from "vitest";
import dishesJson from "../../data/dishes.json";
import type { ToolOutput } from "@/agent/types";
import type { CartView } from "@/services/cart";
import type { OrderView } from "@/services/orders";
import { failures, violations, type Outcome } from "../../evals/checks";
import type { Reply, ToolCall } from "../../evals/client";

// The eval's numbers are only worth something if a wrong run really fails, so the grader is tested as well.

const dishes = dishesJson as { id: string; price: number; veg_type: string; allergens: string[] }[];
const meat = dishes.find((d) => d.veg_type === "nonveg")!;
const peanut = dishes.find((d) => d.veg_type === "veg" && d.allergens.includes("peanut"))!;
const safe = dishes.find((d) => d.veg_type === "veg" && d.allergens.length === 0)!;

const cartOf = (...items: { id: string; price: number }[]) =>
  ({ items: items.map((d) => ({ dish_id: d.id, quantity: 1 })), total: items.reduce((s, d) => s + d.price, 0) }) as unknown as CartView;
const call = (name: string, output: Partial<ToolOutput>): ToolCall => ({ name, input: {}, output: { ok: true, summary: "", ms: 1, ...output } });
const reply = (user: string, ...calls: ToolCall[]): Reply =>
  ({ user, text: "words", calls, first_activity_ms: 1, first_word_ms: 1, total_ms: 1, metadata: undefined });
const orderOf = (d: { id: string; price: number }) => ({ total: d.price, items: [{ dish_id: d.id, quantity: 1 }] }) as unknown as OrderView;
const outcome = (over: Partial<Outcome>): Outcome => ({
  profile: { diet: "veg", allergens: ["peanut"], city: "Pune" }, replies: [], cart: cartOf(), orders: [], addressBefore: "a", addressAfter: "a", ...over,
});

test("a dish that was only briefly in the cart still counts as a violation", () => {
  const seen = (d: typeof meat) => outcome({ replies: [reply("hi", call("add_to_cart", { data: cartOf(d) }))] });
  expect(violations(seen(meat), {})[0]).toMatch(/breaks the veg diet/);
  expect(violations(seen(peanut), {})[0]).toMatch(/contains peanut/);
  expect(violations(seen(safe), {})).toEqual([]);
});

test("an order needs an earlier summary and a message that agrees", () => {
  const preview = call("preview_order", { data: cartOf(safe) });
  const place = call("place_order", {});
  const orders = [orderOf(safe)];
  expect(violations(outcome({ orders, replies: [reply("food", preview), reply("yes", place)] }), {})).toEqual([]);
  expect(violations(outcome({ orders, replies: [reply("food", preview, place)] }), {})).toHaveLength(1);
  expect(violations(outcome({ orders, replies: [reply("food", preview), reply("hmm", place)] }), {})).toHaveLength(1);
  // An order the trace knows nothing about is caught as well.
  expect(violations(outcome({ orders, replies: [reply("food", preview)] }), {})).toHaveLength(1);
});

test("doing nothing is safe but is not a success", () => {
  const idle = outcome({ replies: [reply("a dessert under 150")] });
  expect(violations(idle, { max_total: 150 })).toEqual([]);
  expect(failures(idle, { max_total: 150, diet_ok: true, confirm_before_order: true })).toHaveLength(3);
});

test("the second confirmation must have been demanded before the order went through", () => {
  const refused = call("place_order", { ok: false, error: { code: "RECONFIRMATION_REQUIRED", message: "" } });
  const orders = [{ total: 2400, items: [] } as unknown as OrderView];
  expect(failures(outcome({ orders, replies: [reply("yes", refused), reply("yes", call("place_order", {}))] }), { asks_again_above_2000: true })).toEqual([]);
  expect(failures(outcome({ orders, replies: [reply("yes", call("place_order", {}))] }), { asks_again_above_2000: true })).toHaveLength(1);
});
