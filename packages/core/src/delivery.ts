/** Assumptions behind every ETA. */
export const AVERAGE_SPEED_KMPH = 20;
export const PICKUP_BUFFER_MIN = 3;

export interface Point {
  lat: number;
  lng: number;
}

/** Straight-line (haversine) distance. */
export function distanceKm(a: Point, b: Point): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** ETA = prep time + travel time + pickup buffer, rounded up to whole minutes. */
export function etaMinutes(prepTimeMin: number, km: number): number {
  return Math.ceil(prepTimeMin + (km / AVERAGE_SPEED_KMPH) * 60 + PICKUP_BUFFER_MIN);
}

export const ORDER_FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof ORDER_FLOW)[number] | "CANCELLED";

export const canCancel = (status: OrderStatus) =>
  status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";
export const isFinal = (status: OrderStatus) => status === "DELIVERED" || status === "CANCELLED";

/** When an order reaches each status. `speed` 60 makes a simulated minute last one second. */
export function orderSchedule(order: { placedAt: Date; prepMin: number; etaMin: number }, speed = 1) {
  const at = (minutes: number) => new Date(order.placedAt.getTime() + (minutes * 60_000) / speed);
  const pickedUp = Math.max(order.prepMin, 1.5);
  return [
    { status: "PLACED", at: order.placedAt },
    { status: "ACCEPTED", at: at(0.5) },
    { status: "PREPARING", at: at(1) },
    { status: "OUT_FOR_DELIVERY", at: at(pickedUp) },
    { status: "DELIVERED", at: at(Math.max(order.etaMin, pickedUp + 1)) },
  ] as const;
}
