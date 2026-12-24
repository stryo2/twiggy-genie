"use client";

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { Tiffin } from "./tiffin";

// The side panel: the server's cart and latest order.

interface CartItem { dishId: string; name: string; unitPrice: number; quantity: number; lineTotal: number }
interface Cart { restaurant: { id: string; name: string; isOpen: boolean } | null; items: CartItem[]; total: number; etaMin: number | null; problems: { message: string }[] }
interface Order {
  id: string; status: string; restaurant: { name: string }; total: number;
  items: Omit<CartItem, "lineTotal">[]; estimatedDeliveryAt: string | null;
}

const FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const STATUS_LABELS: Record<string, string> = {
  PLACED: "Order placed", ACCEPTED: "Accepted by the restaurant", PREPARING: "Being cooked",
  OUT_FOR_DELIVERY: "Out for delivery", DELIVERED: "Delivered", CANCELLED: "Cancelled",
};
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function SidePanel({ changes, busy }: { changes: number; busy: boolean }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false); // Small screens only: the panel folds into a bar.

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/state", { cache: "no-store" });
      if (response.status === 401) return window.location.assign("/login");
      if (!response.ok) throw new Error(String(response.status));
      const state = (await response.json()) as { cart: Cart; order: Order | null };
      setCart(state.cart);
      setOrder(state.order);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  // After every cart or order change, and once a reply is complete.
  useEffect(() => { void load(); }, [load, changes, busy]);

  // While an order is on its way, follow it.
  const active = !!order && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(load, 10_000);
    return () => clearInterval(timer);
  }, [active, load]);

  // One tiffin: the cart while there is one, otherwise the order that is on its way, with the lid shut.
  const filling = !!cart && cart.items.length > 0;
  const packed = !filling && active;
  const items = filling
    ? cart.items.map((i) => ({ id: i.dishId, name: `${i.quantity} × ${i.name}`, detail: `₹${i.lineTotal}` }))
    : packed ? order.items.map((i) => ({ id: i.dishId, name: `${i.quantity} × ${i.name}`, detail: `₹${i.unitPrice * i.quantity}` })) : [];
  const count = filling ? cart.items.reduce((n, i) => n + i.quantity, 0) : 0;
  const summary = filling ? `${count} in your cart, ₹${cart.total}` : packed ? STATUS_LABELS[order.status] : "Your cart is empty";

  return (
    <aside className="side" data-open={open} aria-label="Cart and order">
      <button className="side-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{summary}</span><span>{open ? "Hide" : "Show"}</span>
      </button>
      <div className="side-body">
        <section className="cart">
          <h2>{packed ? "Your order" : "Your cart"}</h2>
          <p className="side-note">
            {filling ? <>From {cart.restaurant?.name}{cart.etaMin ? `, about ${cart.etaMin} min away` : ""}</>
              : packed ? <>From {order.restaurant.name}</>
              : failed ? "Could not load the cart. It will try again after your next message."
              : cart ? "Empty for now. Each dish you add gets its own tier." : "Loading…"}
          </p>
          <Tiffin tiers={items} closed={packed} label={packed ? "Dishes in your order" : "Dishes in your cart"} />
          {(filling || packed) && (
            <p className="total"><span>Total</span><Rupees value={filling ? cart.total : order!.total} /></p>
          )}
          {filling && cart.problems.map((p) => <p key={p.message} className="problem">{p.message}</p>)}
        </section>
        {order && <OrderTrack order={order} active={active} showSummary={!packed} />}
      </div>
    </aside>
  );
}

/** A scooter that moves along the road as the order does. */
function OrderTrack({ order, active, showSummary }: { order: Order; active: boolean; showSummary: boolean }) {
  const step = FLOW.indexOf(order.status);
  return (
    <section className="track">
      <h2 aria-live="polite">{active ? STATUS_LABELS[order.status] : `Last order: ${(STATUS_LABELS[order.status] ?? order.status).toLowerCase()}`}</h2>
      {active && order.estimatedDeliveryAt && <p className="side-note">Arrives around {time(order.estimatedDeliveryAt)}</p>}
      {showSummary && <p className="side-note">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from {order.restaurant.name}, ₹{order.total}</p>}
      {active && step >= 0 && (
        <div className="road" data-moving={order.status === "OUT_FOR_DELIVERY"} aria-hidden
          style={{ "--at": step / (FLOW.length - 1) } as CSSProperties}>
          <div className="road-done" />
          {FLOW.map((s, i) => <span key={s} className="stop" data-done={i <= step} />)}
          <div className="rider">
            <svg viewBox="0 0 48 36">
              <rect x="2" y="6" width="15" height="13" rx="2" className="box" />
              <path d="M5 26h26c0-7 3-10 6-11L33 4h-5" className="body" />
              <path d="M19 19h10l2 7H8c0-4 4-7 11-7z" className="seat" />
              <circle cx="11" cy="28" r="5.5" /><circle cx="39" cy="28" r="5.5" />
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}

/** An amount that counts to its new value when it changes. */
function Rupees({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = value;
      return setShown(value);
    }
    let frame = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const t = Math.min(Math.max((now - began) / 450, 0), 1);
      from.current = Math.round(start + (value - start) * (1 - (1 - t) ** 3));
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span>₹{shown}</span>;
}
