import type { ModelMessage } from "ai";

/**
 * The price limit per dish that the user's request was searched with, read from the conversation.
 * Within one user turn the lowest limit counts, so a wider second search doesn't hide the first.
 * A later turn that searches with a limit replaces it; a search without one doesn't.
 */
export function askedPriceLimit(messages: readonly ModelMessage[]): number | null {
  let limit: number | null = null;
  let newTurn = true;
  for (const message of messages) {
    if (message.role === "user") newTurn = true;
    if (message.role !== "assistant" || typeof message.content === "string") continue;
    for (const part of message.content) {
      if (part.type !== "tool-call" || part.toolName !== "search_restaurants") continue;
      const max = (part.input as { max_price?: unknown } | null)?.max_price;
      if (typeof max !== "number") continue;
      limit = newTurn || limit === null ? max : Math.min(limit, max);
      newTurn = false;
    }
  }
  return limit;
}

/** Adds a warning to a preview for every dish above the limit. Other results, such as errors, come back unchanged. */
export function warnAboveLimit(preview: unknown, limit: number | null): unknown {
  const { items, warnings } = (preview ?? {}) as { items?: { name: string; unit_price: number }[]; warnings?: string[] };
  if (limit === null || !items || !warnings) return preview;
  const added = items.filter((item) => item.unit_price > limit)
    .map((item) => `${item.name} costs ₹${item.unit_price}, above the ₹${limit} limit asked for.`);
  return { ...(preview as object), warnings: [...warnings, ...added] };
}

/** The latest price the conversation has shown for a dish, from a search or a menu. */
function shownDish(messages: readonly ModelMessage[], dishId: string) {
  let found: { name: string; price: number } | undefined;
  const look = (dishes: unknown) => {
    if (Array.isArray(dishes)) found = dishes.find((dish) => dish?.id === dishId) ?? found;
  };
  for (const message of messages) {
    if (message.role !== "tool") continue;
    for (const part of message.content) {
      if (part.type !== "tool-result" || part.output.type !== "json") continue;
      const value = part.output.value as { dishes?: unknown; restaurants?: { dishes?: unknown }[] } | null;
      look(value?.dishes);
      if (part.toolName === "search_restaurants") value?.restaurants?.forEach((restaurant) => look(restaurant.dishes));
    }
  }
  return found;
}

/**
 * Why this dish may not be added yet, or null if it may. The model gets past it by searching with a higher limit
 * in a later turn, so this stops a limit from being forgotten, and the warning in the preview covers the rest.
 */
export function aboveLimitRefusal(messages: readonly ModelMessage[], input: { dish_id?: string; quantity?: number }): string | null {
  const limit = askedPriceLimit(messages);
  const dish = input.dish_id ? shownDish(messages, input.dish_id) : undefined;
  if (limit === null || !dish || input.quantity === 0 || dish.price <= limit) return null;
  return `above_price_limit: ${dish.name} costs ₹${dish.price}, above the ₹${limit} the user asked for. It was not added. `
    + "Tell the user nothing fits, name this price and ask whether to go up to it, then stop. "
    + "Only if their latest message already accepted a higher price: search again with that max_price, then add it.";
}
