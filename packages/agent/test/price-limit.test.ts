import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { askedPriceLimit, warnAboveLimit } from "../src/price-limit.ts";

const user = (content: string): ModelMessage => ({ role: "user", content });
const search = (input: object): ModelMessage =>
  ({ role: "assistant", content: [{ type: "tool-call", toolCallId: "c", toolName: "search_restaurants", input }] });

describe("askedPriceLimit", () => {
  it("is null when no search had a limit", () => {
    expect(askedPriceLimit([user("biryani"), search({ query: "biryani" })])).toBeNull();
  });
  it("survives later searches without a limit, also in a later turn", () => {
    expect(askedPriceLimit([
      user("a dessert under 150"), search({ max_price: 150 }), search({ limit: 10 }),
      user("Go with your first suggestion."), search({ query: "thali" }),
    ])).toBe(150);
  });
  it("is not raised by a wider search in the same turn", () => {
    expect(askedPriceLimit([user("under 150"), search({ max_price: 150 }), search({ max_price: 400 })])).toBe(150);
  });
  it("follows the user to a new limit in a later turn", () => {
    expect(askedPriceLimit([user("under 150"), search({ max_price: 150 }), user("ok, up to 400"), search({ max_price: 400 })])).toBe(400);
  });
});

describe("warnAboveLimit", () => {
  const preview = { total: 399, items: [{ name: "Veg Thali", unit_price: 399 }], warnings: ["over budget"] };
  it("adds a warning for a dish above the limit and keeps the others", () => {
    expect(warnAboveLimit(preview, 150)).toEqual({
      ...preview, warnings: ["over budget", "Veg Thali costs ₹399, above the ₹150 limit asked for."],
    });
  });
  it("compares the price of one dish, not the total for several", () => {
    const two = { total: 280, items: [{ name: "Kheer", unit_price: 140, quantity: 2 }], warnings: [] };
    expect(warnAboveLimit(two, 150)).toEqual(two);
  });
  it("leaves errors and previews without a limit alone", () => {
    expect(warnAboveLimit({ error: "cart_empty" }, 150)).toEqual({ error: "cart_empty" });
    expect(warnAboveLimit(preview, null)).toBe(preview);
  });
});
