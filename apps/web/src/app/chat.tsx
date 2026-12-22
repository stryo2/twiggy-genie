"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";

const SUGGESTIONS = [
  "Something spicy under ₹300 that arrives in 30 minutes",
  "A light lunch, nothing fried",
  "Biryani for two",
  "Where is my order?",
];

/** Tools whose results change the cart or the order, so the side panel reloads after them. */
const STATE_TOOLS = new Set(["add_to_cart", "preview_order", "place_order", "cancel_order"]);

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searched restaurants",
  get_menu: "Read a menu",
  add_to_cart: "Changed the cart",
  view_cart: "Checked the cart",
  preview_order: "Previewed the order",
  place_order: "Placed the order",
  track_order: "Tracked the order",
  cancel_order: "Cancelled the order",
};

export function Chat() {
  const { messages, sendMessage, status, error, stop } = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
  });
  const [input, setInput] = useState("");
  const busy = status === "submitted" || status === "streaming";
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  const send = (text: string) => {
    if (!text.trim() || busy) return;
    sendMessage({ text: text.trim() });
    setInput("");
  };

  // Every finished cart or order tool call, counted: the panel reloads whenever this changes.
  const stateChanges = messages.flatMap((m) => m.parts)
    .filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool" && STATE_TOOLS.has(p.toolName) && p.state === "output-available")
    .length;

  return (
    <div className="main">
      <section className="chat">
        <div className="log" ref={logRef}>
          <div className="log-inner">
            {messages.length === 0 && (
              <div className="welcome">
                <h1>What would you like to eat?</h1>
                <p>Ask Genie for a dish, a cuisine or a budget. It shows you the order and waits for your yes.</p>
                <div className="suggestions">
                  {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
                </div>
              </div>
            )}
            {messages.map((m) => <Message key={m.id} message={m} />)}
            {status === "submitted" && <p className="typing">Genie is thinking…</p>}
            {error && <p className="error">{readError(error)}</p>}
          </div>
        </div>
        <div className="composer">
          <form onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={busy ? "Genie is working…" : "Message Genie"}
              aria-label="Message Genie"
              autoFocus
            />
            {busy
              ? <button type="button" className="btn secondary" onClick={() => stop()}>Stop</button>
              : <button className="btn" disabled={!input.trim()}>Send</button>}
          </form>
        </div>
      </section>
      <SidePanel changes={stateChanges} busy={busy} />
    </div>
  );
}

function readError(error: Error) {
  try {
    return (JSON.parse(error.message) as { error?: string }).error ?? error.message;
  } catch {
    return error.message;
  }
}

/** Text in bubbles; tool calls between them folded into one trace each. */
function Message({ message }: { message: UIMessage }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return <div className="msg user"><div className="bubble">{text}</div></div>;
  }
  const blocks: ({ kind: "text"; text: string } | { kind: "tools"; calls: DynamicToolUIPart[] })[] = [];
  for (const part of message.parts) {
    if (part.type === "text" && part.text.trim()) blocks.push({ kind: "text", text: part.text });
    if (part.type === "dynamic-tool") {
      const last = blocks.at(-1);
      if (last?.kind === "tools") last.calls.push(part);
      else blocks.push({ kind: "tools", calls: [part] });
    }
  }
  return (
    <div className="msg assistant">
      {blocks.map((block, i) => block.kind === "text"
        ? <div key={i} className="bubble"><Markdown>{block.text}</Markdown></div>
        : <Trace key={i} calls={block.calls} />)}
    </div>
  );
}

function callStatus(call: DynamicToolUIPart): { label: string; className: string } {
  if (call.state === "output-error" || call.state === "output-denied") return { label: "refused", className: "refused" };
  if (call.state === "output-available") {
    const failed = !!call.output && typeof call.output === "object" && "error" in call.output;
    return failed ? { label: "refused", className: "refused" } : { label: "done", className: "done" };
  }
  return { label: "running", className: "running" };
}

function Trace({ calls }: { calls: DynamicToolUIPart[] }) {
  const running = calls.some((c) => callStatus(c).className === "running");
  return (
    <details className="trace" open={running}>
      <summary>{running ? "Working" : "Used"} {calls.length} tool{calls.length > 1 ? "s" : ""}: {calls.map((c) => TOOL_LABELS[c.toolName] ?? c.toolName).join(", ")}</summary>
      <div className="calls">
        {calls.map((call) => {
          const { label, className } = callStatus(call);
          const output = call.state === "output-available" ? call.output
            : call.state === "output-error" ? { error: call.errorText }
            : call.state === "output-denied" ? { denied: call.approval?.reason ?? "Not allowed yet." }
            : undefined;
          return (
            <details key={call.toolCallId} className="call">
              <summary>{call.toolName}<span className={`status ${className}`}>{label}</span></summary>
              <pre>{`input  ${JSON.stringify(call.input ?? {}, null, 2)}`}</pre>
              {output !== undefined && <pre>{`output ${JSON.stringify(output, null, 2)}`}</pre>}
            </details>
          );
        })}
      </div>
    </details>
  );
}

// ---- Side panel: the server's cart and latest order ----

interface CartItem { dishId: string; name: string; unitPrice: number; quantity: number; lineTotal: number }
interface Cart { restaurant: { id: string; name: string; isOpen: boolean } | null; items: CartItem[]; total: number; etaMin: number | null; problems: { message: string }[] }
interface Order {
  id: string; status: string; restaurant: { name: string }; total: number;
  items: { name: string; quantity: number }[]; estimatedDeliveryAt: string | null; history: { status: string; at: string }[];
}

const FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const STATUS_LABELS: Record<string, string> = {
  PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Preparing", OUT_FOR_DELIVERY: "Out for delivery", DELIVERED: "Delivered", CANCELLED: "Cancelled",
};
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

function SidePanel({ changes, busy }: { changes: number; busy: boolean }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [failed, setFailed] = useState(false);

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

  const reached = new Set(order?.history.map((h) => h.status));
  return (
    <aside className="side">
      <div className="panel">
        <h3>Cart {cart?.restaurant && <span>{cart.etaMin ? `~${cart.etaMin} min` : ""}</span>}</h3>
        {!cart || cart.items.length === 0 ? <p className="empty">{failed ? "Could not load the cart." : "Empty. Ask Genie for something."}</p> : (
          <>
            <p className="from">from {cart.restaurant?.name}</p>
            <ul className="lines">
              {cart.items.map((item) => <li key={item.dishId}><span>{item.quantity} × {item.name}</span><span>₹{item.lineTotal}</span></li>)}
            </ul>
            <div className="total"><span>Total</span><span>₹{cart.total}</span></div>
            {cart.problems.map((p) => <p key={p.message} className="problem">{p.message}</p>)}
          </>
        )}
      </div>
      <div className="panel">
        <h3>Latest order {order && <span>₹{order.total}</span>}</h3>
        {!order ? <p className="empty">No orders yet.</p> : (
          <>
            <p className="from">{order.restaurant.name} · {order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
            {order.status === "CANCELLED" ? <p className="problem">Cancelled</p> : (
              <ul className="steps">
                {FLOW.map((s) => <li key={s} className={reached.has(s) ? "done" : ""}>{STATUS_LABELS[s]}</li>)}
              </ul>
            )}
            {active && order.estimatedDeliveryAt && <p className="hint">Arrives around {time(order.estimatedDeliveryAt)}</p>}
          </>
        )}
      </div>
    </aside>
  );
}
