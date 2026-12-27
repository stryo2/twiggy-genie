import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { isAffirmative, placeOrderGate } from "../src/gate.ts";

describe("isAffirmative", () => {
  it.each([
    "yes", "Yes!", "yes please", "YES, place it", "ok", "okay go ahead", "sure", "confirm", "yep 👍",
    "haan", "haan ji", "theek hai", "haan kar do", "order kar do", "go for it", "sounds good", "y",
    "Yes, place the order please", "हाँ", "हां जी", "जी हाँ।", "ठीक है, कर दो", "हाँ भाई ऑर्डर कर दो", "यस",
  ])("counts %j as yes", (text) => expect(isAffirmative(text)).toBe(true));

  it.each([
    "", "no", "nope", "not yet", "yes but make it two", "ok wait", "ok, add a dessert first", "yes, no peanuts",
    "cancel", "nahi", "mat karo", "what's the delivery time?", "is it spicy?", "yesterday", "okay so what else",
    "maybe", "hmm", "please", "नहीं", "हाँ लेकिन दो कर दो", "मत करो", "रुको", "जी",
  ])("does not count %j as yes", (text) => expect(isAffirmative(text)).toBe(false));
});

const user = (content: string): ModelMessage => ({ role: "user", content });
const assistant = (content: string): ModelMessage => ({ role: "assistant", content });
const preview = (id: string, total = 300, highValue = false): ModelMessage[] => [
  { role: "assistant", content: [{ type: "tool-call", toolCallId: id, toolName: "preview_order", input: {} }] },
  {
    role: "tool",
    content: [{
      type: "tool-result", toolCallId: id, toolName: "preview_order",
      output: { type: "json", value: { confirmation_id: id, total, requires_high_value_acknowledgement: highValue } },
    }],
  },
  assistant(`That is ₹${total}. Shall I place it?`),
];

describe("placeOrderGate", () => {
  it("refuses without a preview, even after a yes", () => {
    const gate = placeOrderGate([user("order a dosa"), assistant("Found one."), user("yes")]);
    expect(gate.allowed).toBe(false);
  });

  it("refuses until the user says yes after the preview", () => {
    const shown = [user("order a dosa"), ...preview("cnf_a")];
    expect(placeOrderGate(shown).allowed).toBe(false);
    expect(placeOrderGate([...shown, user("is it spicy?")]).allowed).toBe(false);
    expect(placeOrderGate([...shown, user("yes")])).toMatchObject({ allowed: true, acknowledgeHighValue: false });
  });

  it("does not count a preview made after the yes", () => {
    const history = [user("order a dosa"), user("yes"), ...preview("cnf_a")];
    expect(placeOrderGate(history).allowed).toBe(false);
  });

  it("allows only the id of the preview the user saw", () => {
    const history = [user("order"), ...preview("cnf_old"), user("make it two"), ...preview("cnf_new"), user("yes")];
    expect(placeOrderGate(history, "cnf_new").allowed).toBe(true);
    expect(placeOrderGate(history, "cnf_old").allowed).toBe(false);
    expect(placeOrderGate(history, "cnf_made_up").allowed).toBe(false);
  });

  it("refuses when the latest message changes the order", () => {
    const history = [user("order"), ...preview("cnf_a"), user("yes but make it two")];
    expect(placeOrderGate(history, "cnf_a").allowed).toBe(false);
  });

  it("needs two yeses above ₹2,000, and then acknowledges the high value itself", () => {
    const shown = [user("10 biryanis"), ...preview("cnf_big", 2600, true)];
    const once = placeOrderGate([...shown, user("yes")], "cnf_big");
    expect(once.allowed).toBe(false);
    expect(once.reason).toContain("₹2600");
    const twice = placeOrderGate([...shown, user("yes"), assistant("₹2,600 in total. Sure?"), user("yes, place it")], "cnf_big");
    expect(twice).toMatchObject({ allowed: true, acknowledgeHighValue: true });
  });
});
