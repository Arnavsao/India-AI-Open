"use client";

import { useState } from "react";
import type { OrderView } from "@/services/orders";
import { api, messageOf, rupees } from "./api";
import { Icon } from "./icons";

const STAGES = [
  { status: "PLACED", label: "Placed" },
  { status: "ACCEPTED", label: "Accepted" },
  { status: "PREPARING", label: "Being cooked" },
  { status: "OUT_FOR_DELIVERY", label: "On the way" },
  { status: "DELIVERED", label: "Delivered" },
] as const;

function headline(order: OrderView, minutes: number): string {
  if (order.status === "CANCELLED") return "Order cancelled";
  if (order.status === "DELIVERED") return "Delivered. Enjoy!";
  return `Arriving in ${minutes} min`;
}

export function OrderTracker({ order, minutes, onChange }: { order: OrderView; minutes: number | null; onChange: (order: OrderView) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const reached = STAGES.findIndex((s) => s.status === order.status);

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
    <section aria-label={`Order from ${order.restaurant.name}`} className="rounded-xl border border-line bg-card p-4">
      <p role="status" className="text-lg font-semibold tabular-nums">{headline(order, minutes ?? order.minutes_remaining)}</p>
      <p className="text-soft">
        {order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from {order.restaurant.name}, {rupees(order.total)}
      </p>
      {order.status !== "CANCELLED" && (
        <ol className="mt-3 grid gap-1">
          {STAGES.map(({ status, label }, i) => (
            <li key={status} aria-current={i === reached ? "step" : undefined}
              className={`flex items-center gap-2 ${i > reached ? "text-soft" : ""} ${i === reached ? "font-semibold text-leaf" : ""}`}>
              <span className="grid size-5 place-items-center">
                {i <= reached ? <Icon name="check" className="size-4.5" /> : <span className="size-1.5 rounded-full bg-line" />}
              </span>
              {label}
            </li>
          ))}
        </ol>
      )}
      {order.cancellable && (
        <button type="button" onClick={cancel} disabled={busy} className="btn btn-quiet mt-3 text-sm">
          {busy ? "Cancelling" : "Cancel order"}
        </button>
      )}
      {problem && <p role="alert" className="mt-2 text-chilli">{problem}</p>}
    </section>
  );
}
