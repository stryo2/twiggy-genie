import { isStepCount, type LanguageModel, type ModelMessage, streamText, type Tool } from "ai";
import { placeOrderGate, userText } from "./gate.ts";
import { connectMcp, type Fetch } from "./mcp-tools.ts";
import { aboveLimitRefusal, askedPriceLimit, warnAboveLimit } from "./price-limit.ts";
import { buildInstructions, type Profile, type UsualDish } from "./prompt.ts";

/** Most model calls in one turn. A full order (search, menu, add, preview) needs about five. */
export const MAX_STEPS = 10;

export interface GenieOptions {
  /** The Twiggy server, e.g. http://localhost:8787. Tools come from its /mcp endpoint. */
  baseUrl: string;
  /** The user's Twiggy token: the same one any MCP client would use. */
  token: string;
  model: LanguageModel;
  fetch?: Fetch;
  now?: () => Date;
  /** Retries per model call on overload or rate limits, with exponential backoff. */
  maxRetries?: number;
}

export type Genie = Awaited<ReturnType<typeof createGenie>>;

export async function createGenie({ baseUrl, token, model, fetch = globalThis.fetch, now = () => new Date(), maxRetries = 2 }: GenieOptions) {
  const base = baseUrl.replace(/\/$/, "");
  const mcp = await connectMcp({ url: `${base}/mcp`, token, fetch });
  const allTools = Object.keys(mcp.tools);
  const withoutPlacing = allTools.filter((name) => name !== "place_order");

  async function loadProfile(): Promise<Profile> {
    const response = await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Could not load the user's profile (HTTP ${response.status}).`);
    return ((await response.json()) as { profile: Profile }).profile;
  }

  /** Past favourites only help with suggestions, so Genie works without them if they can't be loaded. */
  async function loadUsual(): Promise<UsualDish[]> {
    try {
      const response = await fetch(`${base}/api/usual`, { headers: { Authorization: `Bearer ${token}` } });
      return response.ok ? ((await response.json()) as { usual: UsualDish[] }).usual : [];
    } catch {
      return [];
    }
  }

  // place_order runs with the high-value acknowledgement that the gate decided, never the model's own.
  const placeOrder = mcp.tools.place_order;
  if (!placeOrder?.execute) throw new Error("The MCP server has no place_order tool.");
  const previewOrder = mcp.tools.preview_order;
  if (!previewOrder?.execute) throw new Error("The MCP server has no preview_order tool.");
  const addToCart = mcp.tools.add_to_cart;
  if (!addToCart?.execute) throw new Error("The MCP server has no add_to_cart tool.");
  const tools: Record<string, Tool> = {
    ...mcp.tools,
    // The server doesn't know what price the user asked for; the conversation does.
    add_to_cart: {
      ...addToCart,
      execute: (input: { dish_id?: string; quantity?: number }, options) => {
        const refusal = aboveLimitRefusal(options.messages, input);
        return refusal ? { error: refusal } : addToCart.execute!(input, options);
      },
    } as Tool,
    preview_order: {
      ...previewOrder,
      execute: async (input, options) =>
        warnAboveLimit(await previewOrder.execute!(input, options), askedPriceLimit(options.messages)),
    } as Tool,
    place_order: {
      ...placeOrder,
      execute: (input: { confirmation_id?: string }, options) => {
        const gate = placeOrderGate(options.messages, input.confirmation_id);
        if (!gate.allowed) return { error: `not_approved: ${gate.reason}` };
        return placeOrder.execute!({ ...input, acknowledge_high_value: gate.acknowledgeHighValue }, options);
      },
    } as Tool,
  };

  /**
   * place_order only when the gate allows it. While a second yes is due, only reading the cart:
   * a new preview would start the count of yeses again, and the order could never go through.
   */
  function toolsFor(history: readonly ModelMessage[]) {
    const gate = placeOrderGate(history);
    if (gate.allowed) return allTools;
    return gate.needsSecondYes ? ["view_cart"] : withoutPlacing;
  }

  /**
   * Runs one turn: the model reads the conversation, calls tools, and answers.
   * `messages` is the whole conversation so far, ending with the user's new message.
   * Append `await result.responseMessages` to it afterwards: every step, with its tool calls and results.
   */
  async function reply(messages: ModelMessage[], { abortSignal }: { abortSignal?: AbortSignal } = {}) {
    const [profile, usual] = await Promise.all([loadProfile(), loadUsual()]);
    const serverInstructions = mcp.instructions;
    const latestText = messages.map(userText).findLast((text) => text !== null) ?? "";
    const instructionsFor = (history: readonly ModelMessage[]) =>
      buildInstructions({ profile, usual, serverInstructions, gate: placeOrderGate(history), now: now(), latestText });

    return streamText({
      model,
      instructions: instructionsFor(messages),
      messages,
      tools,
      temperature: 0,
      maxRetries,
      stopWhen: isStepCount(MAX_STEPS),
      abortSignal,
      // Before every step: place_order is offered only when the conversation allows it,
      // and the order state in the instructions is brought up to date.
      prepareStep: ({ messages: history }) => ({
        activeTools: toolsFor(history),
        instructions: instructionsFor(history),
      }),
      // Even if the model calls place_order anyway, the call is denied unless the gate allows it.
      toolApproval: {
        place_order: (input, { messages: history }) => {
          const gate = placeOrderGate(history, (input as { confirmation_id?: string }).confirmation_id);
          return gate.allowed ? { type: "approved", reason: gate.reason } : { type: "denied", reason: gate.reason };
        },
      },
    });
  }

  return { reply, profile: loadProfile, callTool: mcp.call, close: mcp.close };
}
