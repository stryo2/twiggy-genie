"use client";

import type { DynamicToolUIPart } from "ai";
import { VegMark, type VegType } from "./tiffin";

// Tool results drawn as something to act on. Buttons only send chat messages: Genie and the server still decide.

interface Dish { id: string; name: string; price: number; veg_type: VegType; spice_level: number; rating: number; eta_min: number }
interface SearchOutput { restaurants: { id: string; name: string; dishes: Dish[] }[] }
interface PreviewOutput {
  confirmation_id: string; total: number; eta_min: number; address: string | null; city: string;
  requires_high_value_acknowledgement: boolean; warnings: string[];
}

const MAX_CARDS = 8;
/** Tells Genie exactly which dish was picked, since names repeat. Hidden in the bubble. */
const ID_TAG = / \[dish [^\]]*\]$/;
export const withoutId = (text: string) => text.replace(ID_TAG, "");

/** What the last tool that matters in this message left the user to decide, if anything. */
export function Results({ calls, reply, onSend, onEdit }: { calls: DynamicToolUIPart[]; reply: string; onSend: (text: string) => void; onEdit: () => void }) {
  const last = calls.filter((c) => c.toolName !== "view_cart" && c.toolName !== "get_menu").at(-1);
  if (last?.state !== "output-available" || !last.output || typeof last.output !== "object" || "error" in last.output) return null;

  if (last.toolName === "search_restaurants") {
    const { restaurants } = last.output as SearchOutput;
    // The dishes Genie recommends come first. Names are compared without their size, which Genie may leave out.
    const named = (dish: Dish, from: string) => reply.includes(from) && reply.includes(dish.name.replace(/ \(.*\)$/, ""));
    const found = (restaurants ?? [])
      .flatMap((r) => r.dishes.map((dish) => ({ dish, from: r.name })))
      .sort((a, b) => Number(named(b.dish, b.from)) - Number(named(a.dish, a.from)))
      .slice(0, MAX_CARDS);
    if (found.length === 0) return null;
    return (
      <ul className="dishes" aria-label="Dishes found">
        {found.map(({ dish, from }) => (
          <li key={dish.id} className="dish">
            <p className="dish-name"><VegMark type={dish.veg_type} />{dish.name}</p>
            <p className="dish-from">{from}</p>
            <p className="dish-facts">
              <span>{dish.eta_min} min</span>
              <span aria-label={`Rated ${dish.rating} out of 5`}>★ {dish.rating}</span>
              <Spice level={dish.spice_level} />
            </p>
            <button onClick={() => onSend(`Add ${dish.name} (₹${dish.price}) from ${from} [dish ${dish.id}]`)}
              aria-label={`Add ${dish.name} from ${from}, ₹${dish.price}`}>
              <strong>₹{dish.price}</strong><span>Add</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  if (last.toolName === "preview_order") {
    const preview = last.output as PreviewOutput;
    if (!preview.confirmation_id) return null;
    return (
      <div className="confirm">
        <dl>
          <div><dt>Total</dt><dd>₹{preview.total}</dd></div>
          <div><dt>Arrives in</dt><dd>{preview.eta_min} min</dd></div>
          <div><dt>Deliver to</dt><dd>{preview.address ?? preview.city}</dd></div>
        </dl>
        {/* Warnings are worded for the model; here they speak to the user. */}
        {preview.warnings.map((w) => <p key={w} className="problem">{w.replace(/\s*Ask the user[^.]*\./, "").replace(/\bthe user's\b/g, "your")}</p>)}
        {preview.requires_high_value_acknowledgement && <p className="confirm-note">Large order: Genie will ask you once more.</p>}
        <div className="row">
          {/* A plain yes, as the order gate expects from the user. */}
          <button className="btn" onClick={() => onSend("Yes, place the order")}>Place order</button>
          <button className="btn quiet" onClick={onEdit}>Change something</button>
        </div>
      </div>
    );
  }
  return null;
}

function Spice({ level }: { level: number }) {
  if (level === 0) return <span>Not spicy</span>;
  return (
    <span className="spice" role="img" aria-label={`Spice ${level} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} viewBox="0 0 10 16" data-on={n <= level}><path d="M5 4c3 0 4 2 3.6 5C8 12.5 5 15 1.5 15.5 3.5 13 2 10 2 7.5 2 5.5 3 4 5 4zM5 4c0-1.5.5-2.5 2-3" /></svg>
      ))}
    </span>
  );
}
