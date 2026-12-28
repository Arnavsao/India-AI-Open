"use client";

import { useState } from "react";
import type { OrderView } from "@/services/orders";
import { api, messageOf, rupees } from "./api";
import { Icon, type IconName } from "./icons";

const STAGES: { status: OrderView["status"]; label: string; icon: IconName }[] = [
  { status: "PLACED", label: "Order placed", icon: "receipt" },
  { status: "ACCEPTED", label: "Restaurant accepted", icon: "check" },
  { status: "PREPARING", label: "Being cooked", icon: "pot" },
  { status: "OUT_FOR_DELIVERY", label: "On the way", icon: "rider" },
  { status: "DELIVERED", label: "Delivered. Enjoy!", icon: "home" },
];

// The order as a route: five stops, with the current one lit and pulsing, and the line filling behind it.
export function OrderTracker({ order, minutes, onChange }: { order: OrderView; minutes: number | null; onChange: (order: OrderView) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const reached = STAGES.findIndex((s) => s.status === order.status);
  const cancelled = order.status === "CANCELLED";
  const done = order.status === "DELIVERED";
  const left = minutes ?? order.minutes_remaining;

  async function cancel() {
    setBusy(true);
    setProblem("");
    try {
      onChange(await api<OrderView>("POST", `/api/orders/${order.order_id}/cancel`));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={`Order from ${order.restaurant.name}`} className="card animate-rise overflow-hidden">
      <div className="flex items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <p role="status" className="font-semibold">{cancelled ? "Order cancelled" : STAGES[reached]?.label}</p>
          <p className="truncate text-sm text-soft">{order.restaurant.name}</p>
        </div>
        {!cancelled && !done && (
          <p className="shrink-0 rounded-2xl bg-veg px-3 py-1.5 text-center leading-none text-white">
            <span className="block text-xl font-bold tabular-nums">{left}</span>
            <span className="text-[0.6875rem] font-medium">min</span>
          </p>
        )}
        {done && <span className="grid size-10 place-items-center rounded-full bg-veg text-white animate-pop"><Icon name="check" /></span>}
      </div>

      {!cancelled && (
        <ol className="relative mx-4 mb-4 flex justify-between">
          <span className="absolute top-1/2 right-4 left-4 h-1 -translate-y-1/2 rounded-full bg-line" />
          <span className="absolute top-1/2 left-4 h-1 -translate-y-1/2 rounded-full bg-veg transition-[width] duration-700 ease-out"
            style={{ width: `calc((100% - 2rem) * ${Math.max(0, reached) / (STAGES.length - 1)})` }} />
          {STAGES.map(({ status, label, icon }, i) => (
            <li key={status} aria-current={i === reached ? "step" : undefined} aria-label={label}
              className={`relative grid size-9 place-items-center rounded-full transition-colors duration-300 ${
                i < reached ? "bg-veg text-white" : i === reached ? "bg-veg text-white shadow-lift" : "border border-line bg-card text-soft"
              }`}>
              {i === reached && !done && <span className="absolute inset-0 rounded-full bg-veg animate-ring" />}
              <Icon name={i < reached ? "check" : icon} className="relative size-4.5" />
            </li>
          ))}
        </ol>
      )}

      <div className="flex items-center gap-3 border-t border-dashed border-line bg-panel/50 px-4 py-2.5 text-sm">
        <p className="min-w-0 flex-1 truncate text-soft">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
        <p className="shrink-0 font-semibold tabular-nums">{rupees(order.total)}</p>
        {order.cancellable && (
          <button type="button" onClick={cancel} disabled={busy} className="press min-h-9 shrink-0 rounded-full border border-line bg-card px-3 font-semibold text-chilli enabled:hover:border-chilli disabled:opacity-50">
            {busy ? "Cancelling" : "Cancel"}
          </button>
        )}
      </div>
      {problem && <p role="alert" className="px-4 pb-3 text-sm text-chilli">{problem}</p>}
    </section>
  );
}
