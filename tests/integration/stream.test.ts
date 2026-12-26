import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET } from "@/app/api/orders/[id]/stream/route";
import { dishesOf, restaurantsIn } from "@/domain/catalogue";
import type { Profile } from "@/domain/types";
import { createApiToken } from "@/services/auth";
import { addToCart } from "@/services/cart";
import type { OrderUpdate } from "@/services/orders";
import { cancelOrder, placeOrder, previewOrder } from "@/services/orders";
import { makeUser, resetMutableTables } from "./setup";

beforeEach(resetMutableTables);
afterEach(() => vi.unstubAllEnvs());

async function order(me: Profile) {
  const d = restaurantsIn("Bengaluru").filter((r) => r.is_open).flatMap((r) => dishesOf(r.id)).find((x) => x.price < 400)!;
  await addToCart(me, d.id);
  return placeOrder(me, (await previewOrder(me)).confirmation_id);
}

async function open(me: Profile, id: string): Promise<Response> {
  const { token } = await createApiToken(me, "test");
  const req = new Request("http://test/stream", { headers: { authorization: `Bearer ${token}` } });
  return GET(req, { params: Promise.resolve({ id }) });
}

function updates(body: string): OrderUpdate[] {
  return body.split("\n\n").filter((e) => e.startsWith("data: ")).map((e) => JSON.parse(e.slice(6)));
}

test("sends every status once, then closes when delivered", async () => {
  vi.stubEnv("SIM_SPEED", "600"); // one simulated minute lasts 100 ms, well above the 20 ms the stream wakes up late
  const me = await makeUser();
  const placed = await order(me);
  const res = await open(me, placed.order_id);
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  const statuses = updates(await res.text()).map((u) => u.order.status);
  // The first stages may already have passed before the stream opened, but the order is fixed and none repeats.
  const all = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
  expect(all.slice(-statuses.length)).toEqual(statuses);
  expect(statuses.slice(-2)).toEqual(["OUT_FOR_DELIVERY", "DELIVERED"]);
});

test("a cancelled order sends one final update, and another user's order is a 404", async () => {
  const me = await makeUser();
  const placed = await order(me);
  await cancelOrder(me, placed.order_id);
  const sent = updates(await (await open(me, placed.order_id)).text());
  expect(sent.map((u) => [u.order.status, u.ms_to_next])).toEqual([["CANCELLED", null]]);
  expect((await open(await makeUser(), placed.order_id)).status).toBe(404);
});
