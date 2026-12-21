import { expect, test } from "vitest";
import { isCancellable, minutesRemaining, planSchedule, statusAt } from "../../src/domain/simulator";
import type { OrderStatus } from "../../src/domain/simulator";

const t0 = new Date("2026-12-22T06:00:00Z");
const s = planSchedule(t0, 10, 20, 30); // 1 sim minute = 2000 ms
const at = (ms: number) => statusAt(s, null, new Date(t0.getTime() + ms));

test("planSchedule places each step on the simulated clock", () => {
  expect(s.placed_at.getTime()).toBe(t0.getTime());
  expect(s.accepted_at.getTime() - t0.getTime()).toBe(2000);
  expect(s.preparing_at.getTime() - t0.getTime()).toBe(4000);
  expect(s.out_for_delivery_at.getTime() - t0.getTime()).toBe(20000);
  expect(s.delivered_at.getTime() - t0.getTime()).toBe(60000);
});

test("statusAt changes exactly at each timestamp", () => {
  expect([0, 1999, 2000, 4000, 19999, 20000, 59999, 60000, 9e9].map(at)).toEqual([
    "PLACED", "PLACED", "ACCEPTED", "PREPARING", "PREPARING",
    "OUT_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERED",
  ]);
});

test("a cancellation sticks from cancelledAt on", () => {
  const cancelledAt = new Date(t0.getTime() + 5000);
  expect(statusAt(s, cancelledAt, new Date(t0.getTime() + 9e9))).toBe("CANCELLED");
  expect(statusAt(s, cancelledAt, new Date(t0.getTime() + 4999))).toBe("PREPARING");
});

test("isCancellable only before the order leaves the kitchen", () => {
  const all: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"];
  expect(all.map(isCancellable)).toEqual([true, true, true, false, false, false]);
});

test("minutesRemaining counts simulated minutes, rounded up, floor 0", () => {
  expect(minutesRemaining(s, new Date(t0.getTime() + 20000), 30)).toBe(20);
  expect(minutesRemaining(s, new Date(t0.getTime() + 21), 30)).toBe(30);
  expect(minutesRemaining(s, new Date(t0.getTime() + 9e9), 30)).toBe(0);
});
