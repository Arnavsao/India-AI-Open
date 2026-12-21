export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface Schedule {
  placed_at: Date;
  accepted_at: Date;
  preparing_at: Date;
  out_for_delivery_at: Date;
  delivered_at: Date;
}

// One simulated minute lasts this many real milliseconds.
function msPerSimMinute(simSpeed: number): number {
  return 60000 / simSpeed;
}

// Plans every status change up front; status later is a pure function of these times.
export function planSchedule(
  placedAt: Date,
  prepMinutes: number,
  travelMinutes: number,
  simSpeed: number,
): Schedule {
  const ms = msPerSimMinute(simSpeed);
  const at = (simMinutes: number) => new Date(placedAt.getTime() + simMinutes * ms);
  return {
    placed_at: placedAt,
    accepted_at: at(1),
    preparing_at: at(2),
    out_for_delivery_at: at(prepMinutes),
    delivered_at: at(prepMinutes + travelMinutes), // lands exactly on the quoted ETA
  };
}

export function statusAt(schedule: Schedule, cancelledAt: Date | null, now: Date): OrderStatus {
  const t = now.getTime();
  // A cancellation wins over every later transition.
  if (cancelledAt !== null && t >= cancelledAt.getTime()) return "CANCELLED";
  if (t >= schedule.delivered_at.getTime()) return "DELIVERED";
  if (t >= schedule.out_for_delivery_at.getTime()) return "OUT_FOR_DELIVERY";
  if (t >= schedule.preparing_at.getTime()) return "PREPARING";
  if (t >= schedule.accepted_at.getTime()) return "ACCEPTED";
  return "PLACED";
}

// Only orders still in the kitchen can be cancelled.
export function isCancellable(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";
}

// Simulated minutes until delivery, rounded up, never negative.
export function minutesRemaining(schedule: Schedule, now: Date, simSpeed: number): number {
  const realMsLeft = schedule.delivered_at.getTime() - now.getTime();
  if (realMsLeft <= 0) return 0;
  return Math.ceil(realMsLeft / msPerSimMinute(simSpeed));
}
