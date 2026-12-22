import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { dynamicTool, jsonSchema, type JSONSchema7, type Tool } from "ai";

export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface McpTools {
  tools: Record<string, Tool>;
  /** What the server tells every client about using its tools. */
  instructions: string;
  /** Calls a tool directly, outside the model, e.g. to refresh the cart panel. */
  call: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
  close: () => Promise<void>;
}

/** Text of a tool result's content, for errors and for servers that send no structured content. */
function textOf(content: unknown): string {
  return Array.isArray(content)
    ? content.map((part) => (part?.type === "text" ? String(part.text) : "")).join("\n")
    : "";
}

/**
 * Connects to Twiggy's MCP server as this user, the same way any other MCP client does,
 * and turns its tools into AI SDK tools. Genie gets no shortcut around the server's checks.
 */
export async function connectMcp({ url, token, fetch }: { url: string; token: string; fetch?: Fetch }): Promise<McpTools> {
  const client = new Client({ name: "genie", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    ...(fetch ? { fetch } : {}),
  }));

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    try {
      const result = await client.callTool({ name, arguments: args });
      // Errors go back to the model as data, so that it can tell the user or try something else.
      if (result.isError) return { error: textOf(result.content) };
      return result.structuredContent ?? { text: textOf(result.content) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };

  const { tools: listed } = await client.listTools();
  const tools: Record<string, Tool> = {};
  for (const listedTool of listed) {
    tools[listedTool.name] = dynamicTool({
      description: listedTool.description ?? listedTool.title ?? listedTool.name,
      inputSchema: jsonSchema(listedTool.inputSchema as JSONSchema7),
      execute: (input) => call(listedTool.name, input as Record<string, unknown>),
    });
  }
  return { tools, instructions: client.getInstructions() ?? "", call, close: () => client.close() };
}
