import { createGenie, resolveModel } from "@twiggy/agent";
import { convertToModelMessages, createUIMessageStreamResponse, type UIMessage } from "ai";
import { API_URL, getToken } from "@/lib/api";

// One turn can take several model and tool calls in a row.
export const maxDuration = 120;

/** One line for the user: the provider's own message where there is one. */
function describe(error: unknown): string {
  const last = (error as { lastError?: unknown })?.lastError ?? error;
  const { statusCode, message } = (last ?? {}) as { statusCode?: number; message?: string };
  if (statusCode === 429 || statusCode === 503) return "The AI model is busy right now. Send your message again in a moment.";
  return message ?? "Something went wrong.";
}

export async function POST(request: Request) {
  const token = await getToken();
  if (!token) return Response.json({ error: "Log in first." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { messages?: UIMessage[] } | null;
  // The browser sends the conversation so far. Only user and assistant turns: a client never writes system text.
  const history = (body?.messages ?? []).filter((m) => m.role === "user" || m.role === "assistant").slice(-60);
  if (history.at(-1)?.role !== "user") return Response.json({ error: "The last message must be the user's." }, { status: 400 });

  let genie;
  try {
    genie = await createGenie({ baseUrl: API_URL, token, model: resolveModel(), maxRetries: 3 });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Could not reach the Twiggy server. Try again in a moment." }, { status: 502 });
  }

  const messages = await convertToModelMessages(history, { ignoreIncompleteToolCalls: true });
  const result = await genie.reply(messages, { abortSignal: request.signal });
  return createUIMessageStreamResponse({
    stream: result.toUIMessageStream({
      originalMessages: history,
      onError: (error) => {
        console.error(error);
        return describe(error);
      },
      onEnd: () => genie.close(),
    }),
  });
}
