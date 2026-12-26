"use client";

import { useEffect, useState } from "react";
import type { OrderUpdate, OrderView } from "@/services/orders";

// Follows one order over Server-Sent Events. EventSource reconnects by itself when the connection drops, and the
// first message after that brings the page up to date. Between messages the minutes count down locally.
export function useLiveOrder(orderId: string | null, onUpdate: (order: OrderView) => void): number | null {
  const [minutes, setMinutes] = useState<{ id: string; left: number } | null>(null);

  useEffect(() => {
    if (!orderId) return;
    let deliveredAt = 0;
    let msPerMinute = 60_000;
    const show = () => setMinutes({ id: orderId, left: Math.max(0, Math.ceil((deliveredAt - Date.now()) / msPerMinute)) });

    const source = new EventSource(`/api/orders/${orderId}/stream`);
    source.onmessage = (event) => {
      const update = JSON.parse(event.data) as OrderUpdate;
      deliveredAt = Date.now() + update.ms_to_delivery;
      msPerMinute = update.ms_per_minute;
      show();
      onUpdate(update.order);
      if (update.ms_to_next === null) source.close();
    };
    const timer = setInterval(show, 1000);
    return () => {
      source.close();
      clearInterval(timer);
    };
  }, [orderId, onUpdate]);

  return minutes && minutes.id === orderId ? minutes.left : null;
}
