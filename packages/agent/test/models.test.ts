import { APICallError, streamText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveModel, withFallback } from "../src/models.ts";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const answers = (text: string) => new MockLanguageModelV4({
  doStream: async () => ({
    stream: new ReadableStream({
      start(c) {
        c.enqueue({ type: "text-start", id: "t" });
        c.enqueue({ type: "text-delta", id: "t", delta: text });
        c.enqueue({ type: "text-end", id: "t" });
        c.enqueue({ type: "finish", finishReason: { unified: "stop", raw: undefined }, usage });
        c.close();
      },
    }),
  }),
});
const fails = (statusCode: number) => new MockLanguageModelV4({
  doStream: async () => { throw new APICallError({ message: `HTTP ${statusCode}`, url: "", requestBodyValues: {}, statusCode }); },
});
const ask = async (...models: MockLanguageModelV4[]) => {
  let error: unknown;
  const result = streamText({ model: withFallback(models), prompt: "hi", maxRetries: 0, onError: (e) => { error = e.error; } });
  let text = "";
  for await (const part of result.fullStream) if (part.type === "text-delta") text += part.text;
  return { text, error: error as APICallError | undefined };
};

describe("withFallback", () => {
  beforeEach(() => { vi.spyOn(console, "warn").mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("uses the first model while it works", async () => {
    const second = answers("second");
    expect((await ask(answers("first"), second)).text).toBe("first");
    expect(second.doStreamCalls).toHaveLength(0);
  });
  it.each([404, 429, 503])("moves on when a model answers %i", async (status) => {
    expect((await ask(fails(status), answers("second"))).text).toBe("second");
  });
  it("doesn't hide a bad request behind another model", async () => {
    const second = answers("second");
    expect((await ask(fails(400), second)).error?.statusCode).toBe(400);
    expect(second.doStreamCalls).toHaveLength(0);
  });
  it("reports the failure when no model is left", async () => {
    expect((await ask(fails(503), fails(429))).error?.statusCode).toBe(429);
  });
});

describe("resolveModel", () => {
  it("reads a list, with spaces", () => {
    expect(resolveModel("google:gemini-a, google:gemini-b")).toMatchObject({ modelId: "gemini-a,gemini-b" });
  });
  it("names the entry that is wrong", () => {
    expect(() => resolveModel("google:gemini-a,gemini-b")).toThrow('not "gemini-b"');
  });
});
