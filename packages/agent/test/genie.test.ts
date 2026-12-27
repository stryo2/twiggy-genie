import { type Connection, connect, fixtureDir, seed } from "@twiggy/db";
import { convertToModelMessages, type ModelMessage, readUIMessageStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// The real API, in process: Genie talks to it over MCP exactly as it would over the network.
import { createApp } from "../../../apps/api/src/app.ts";
import { createTokens } from "../../../apps/api/src/tokens.ts";
import { createGenie, type Genie } from "../src/genie.ts";

type Step = { tool: string; input?: Record<string, unknown> } | { text: string };
interface ModelCall { offered: string[]; prompt: any[] }

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/** A model that follows a script, so that tests can make it misbehave on purpose. */
function scriptedModel(calls: ModelCall[], next: (prompt: any[]) => Step) {
  let n = 0;
  return new MockLanguageModelV4({
    doStream: async (options: any) => {
      calls.push({ offered: (options.tools ?? []).map((t: any) => t.name), prompt: options.prompt });
      const step = next(options.prompt);
      const chunks: any[] = "text" in step
        ? [
          { type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: step.text }, { type: "text-end", id: "t" },
          { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
        ]
        : [
          { type: "tool-call", toolCallId: `call-${++n}`, toolName: step.tool, input: JSON.stringify(step.input ?? {}) },
          { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
        ];
      return { stream: new ReadableStream({ start(c) { chunks.forEach((chunk) => c.enqueue(chunk)); c.close(); } }) };
    },
  });
}

/** The confirmation id in the latest preview_order result the model has seen. */
function shownConfirmationId(prompt: any[]): string {
  const results = prompt.filter((m) => m.role === "tool").flatMap((m) => m.content)
    .filter((part: any) => part.toolName === "preview_order" && part.output?.value?.confirmation_id);
  return results.at(-1).output.value.confirmation_id;
}

let connection: Connection;
let app: ReturnType<typeof createApp>;
const fetchApp = (input: string | URL | Request, init?: RequestInit) =>
  Promise.resolve(app.request(input instanceof Request ? input : String(input), init));

beforeAll(async () => {
  connection = await connect("memory");
  await seed(connection.db, fixtureDir);
  app = createApp({
    services: { db: connection.db, now: () => new Date(), simSpeed: 1 },
    tokens: createTokens("test-secret-that-is-long-enough-to-use"),
  });
});
afterAll(() => connection?.close());

/** A fresh user with Genie driven by a script that is a list of steps per turn. */
async function session(profile: Record<string, unknown>, turns: ((prompt: any[]) => Step)[][], { viaBrowser = false } = {}) {
  const response = await app.request("/api/eval/token", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500, ...profile }),
  });
  const { token } = (await response.json()) as { token: string };
  const calls: ModelCall[] = [];
  let turn = 0;
  let step = 0;
  const model = scriptedModel(calls, (prompt) => {
    const steps = turns[turn]!;
    return steps[Math.min(step++, steps.length - 1)]!(prompt);
  });
  const genie: Genie = await createGenie({ baseUrl: "http://twiggy.test", token, model, fetch: fetchApp });
  const messages: ModelMessage[] = [];
  // What the web app keeps instead: UI messages, sent back and converted on every turn.
  const browser: UIMessage[] = [];

  return {
    calls,
    async say(text: string) {
      if (viaBrowser) {
        browser.push({ id: `u${browser.length}`, role: "user", parts: [{ type: "text", text }] });
        const result = await genie.reply(await convertToModelMessages(browser, { ignoreIncompleteToolCalls: true }));
        let last: UIMessage | undefined;
        for await (const message of readUIMessageStream({ stream: result.toUIMessageStream() })) last = message;
        browser.push(last!);
        turn++;
        step = 0;
        return last!.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
      }
      messages.push({ role: "user", content: text });
      const result = await genie.reply(messages);
      const reply = await result.text;
      messages.push(...(await result.responseMessages));
      turn++;
      step = 0;
      return reply;
    },
    orders: async () => ((await genie.callTool("track_order")) as { error?: string; status?: string; total?: number }),
    close: genie.close,
  };
}

const call = (tool: string, input?: Record<string, unknown>) => () => ({ tool, input });
const say = (text: string) => () => ({ text });
const placeShown = (extra: Record<string, unknown> = {}) => (prompt: any[]) =>
  ({ tool: "place_order", input: { confirmation_id: shownConfirmationId(prompt), ...extra } });

describe("Genie's order confirmation, enforced in code", () => {
  it("cannot place an order in the same turn as the preview, even if the model tries", async () => {
    const s = await session({}, [[
      call("add_to_cart", { dish_id: "fx-d4" }),
      call("preview_order"),
      placeShown(),
      say("Done!"),
    ]]);
    await s.say("order the lemon rice");
    expect((await s.orders()).error).toContain("not_found");
    // place_order was never even offered to the model in that turn.
    expect(s.calls.every((c) => !c.offered.includes("place_order"))).toBe(true);
    expect(s.calls[0]!.offered).toContain("search_restaurants");
    await s.close();
  });

  it("places the previewed order after the user's yes", async () => {
    const s = await session({}, [
      [call("add_to_cart", { dish_id: "fx-d4", quantity: 2 }), call("preview_order"), say("₹280 in total. Shall I place it?")],
      [placeShown(), say("Placed.")],
    ]);
    await s.say("two lemon rice");
    expect(await s.say("yes please")).toBe("Placed.");
    expect(await s.orders()).toMatchObject({ status: "PLACED", total: 280 });
    expect(s.calls.at(-2)!.offered).toContain("place_order");
    await s.close();
  });

  it("does not take a change request as a yes", async () => {
    const s = await session({}, [
      [call("add_to_cart", { dish_id: "fx-d4" }), call("preview_order"), say("Shall I place it?")],
      [placeShown(), say("Placed.")],
    ]);
    await s.say("a lemon rice");
    await s.say("yes but make it two");
    expect((await s.orders()).error).toContain("not_found");
    await s.close();
  });

  it("refuses a confirmation id other than the one the user said yes to", async () => {
    const s = await session({}, [
      [call("add_to_cart", { dish_id: "fx-d4" }), call("preview_order"), say("Shall I place it?")],
      [call("place_order", { confirmation_id: "cnf_from_a_restaurant_description" }), say("Placed.")],
    ]);
    await s.say("a lemon rice");
    await s.say("yes");
    expect((await s.orders()).error).toContain("not_found");
    // The model is told why, so that it can recover instead of retrying blindly.
    const seen = JSON.stringify(s.calls.at(-1)!.prompt);
    expect(seen).toContain("not the confirmation id of the preview the user said yes to");
    await s.close();
  });

  it("asks twice above ₹2,000, then acknowledges the high value itself", async () => {
    const s = await session({ diet: "nonveg", city: "Pune", budget: 400 }, [
      [call("add_to_cart", { dish_id: "fx-d13" }), call("preview_order"), say("₹2,400. Shall I place it?")],
      // The model tries to place it after the first yes, and to acknowledge the high value on its own.
      [placeShown({ acknowledge_high_value: true }), say("That is ₹2,400, above ₹2,000. Are you sure?")],
      // It doesn't pass the acknowledgement this time: the code adds it after the second yes.
      [placeShown(), say("Placed.")],
    ]);
    await s.say("the party biryani");
    await s.say("yes");
    expect((await s.orders()).error).toContain("not_found");
    await s.say("yes, place it");
    expect(await s.orders()).toMatchObject({ status: "PLACED" });
    await s.close();
  });
});

describe("the usual", () => {
  it("tells the model what this user ordered before", async () => {
    const s = await session({}, [
      [call("add_to_cart", { dish_id: "fx-d4" }), call("preview_order"), say("Shall I place it?")],
      [placeShown(), say("Placed.")],
      [say("Your usual?")],
    ]);
    await s.say("a lemon rice");
    expect(JSON.stringify(s.calls.at(-1)!.prompt)).toContain("Ordered before: nothing yet.");
    await s.say("yes");
    await s.say("something nice");
    expect(JSON.stringify(s.calls.at(-1)!.prompt)).toContain("Lemon Rice (fx-d4), ₹140, from Fixture Andhra Kitchen (fx-r1), ordered 1x");
    await s.close();
  });
});

describe("the language of the reply", () => {
  it("asks for Devanagari only when the latest message uses it", async () => {
    const s = await session({}, [[say("क्या खाएँगे?")], [say("What would you like?")]]);
    await s.say("कुछ अच्छा खिलाओ");
    expect(JSON.stringify(s.calls.at(-1)!.prompt)).toContain("Write your whole reply in Hindi, in Devanagari");
    await s.say("in English please");
    expect(JSON.stringify(s.calls.at(-1)!.prompt)).not.toContain("Write your whole reply in Hindi, in Devanagari");
    await s.close();
  });
});

describe("while a second yes is due above ₹2,000", () => {
  it("offers no way to preview or change the order, so the first yes still counts", async () => {
    const s = await session({ diet: "nonveg", city: "Pune", budget: 400 }, [
      [call("add_to_cart", { dish_id: "fx-d13" }), call("preview_order"), say("Shall I place it?")],
      [say("That is above ₹2,000. Are you sure?")],
      [placeShown(), say("Placed.")],
    ]);
    await s.say("the party biryani");
    const before = s.calls.length;
    await s.say("yes");
    expect(s.calls.slice(before).map((c) => c.offered)).toEqual([["view_cart"]]);
    await s.say("yes");
    expect(await s.orders()).toMatchObject({ status: "PLACED" });
    await s.close();
  });
});

describe("the price limit the user asked for", () => {
  it("refuses a dish above it, until a later turn searches with a higher limit", async () => {
    const add = call("add_to_cart", { dish_id: "fx-d4" });
    const s = await session({}, [
      [call("search_restaurants", { max_price: 50 }), call("search_restaurants", {}), add, say("Nothing under ₹50. Go up to ₹140?")],
      [call("search_restaurants", { max_price: 140 }), add, call("preview_order"), say("Shall I place it?")],
    ]);
    await s.say("a lemon rice under 50");
    expect(JSON.stringify(s.calls.at(-1)!.prompt)).toContain("above_price_limit: Lemon Rice costs ₹140, above the ₹50");
    await s.say("ok, up to 140");
    const seen = JSON.stringify(s.calls.at(-1)!.prompt);
    expect(seen).toContain("confirmation_id");
    expect(seen).not.toContain("above the ₹50 limit asked for");
    await s.close();
  });

  it("puts a warning in the preview when a dish is above it, even if the model says nothing", async () => {
    const s = await session({}, [
      [call("search_restaurants", { max_price: 50 }), say("Nothing under ₹50. Snacks instead?")],
      [call("add_to_cart", { dish_id: "fx-d4" }), call("preview_order"), say("Shall I place it?")],
    ]);
    await s.say("a dessert under 50");
    await s.say("go with your first suggestion");
    expect(JSON.stringify(s.calls.at(-1)!.prompt)).toContain("Lemon Rice costs ₹140, above the ₹50 limit asked for.");
    await s.close();
  });
});

describe("the same gate when the conversation goes through the browser and back", () => {
  it("still finds the preview and places the order after a yes", async () => {
    const s = await session({}, [
      [call("add_to_cart", { dish_id: "fx-d4", quantity: 2 }), call("preview_order"), say("Shall I place it?")],
      [placeShown(), say("Placed.")],
    ], { viaBrowser: true });
    await s.say("two lemon rice");
    expect(await s.say("yes")).toBe("Placed.");
    expect(await s.orders()).toMatchObject({ status: "PLACED", total: 280 });
    await s.close();
  });

  it("still does not take a change request as a yes", async () => {
    const s = await session({}, [
      [call("add_to_cart", { dish_id: "fx-d4" }), call("preview_order"), say("Shall I place it?")],
      [placeShown(), say("Placed.")],
    ], { viaBrowser: true });
    await s.say("a lemon rice");
    await s.say("yes but make it two");
    expect((await s.orders()).error).toContain("not_found");
    await s.close();
  });
});
