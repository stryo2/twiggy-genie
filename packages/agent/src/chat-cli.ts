// Chat with Genie in the terminal, against a running Twiggy server, as a fresh test user.
// npm run chat -w @twiggy/agent -- [server-url] ['{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}']
// Needs GOOGLE_GENERATIVE_AI_API_KEY (or GROQ_API_KEY with GENIE_MODEL=groq:...) in .env.local, .env or the environment.
import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import type { ModelMessage } from "ai";
import { createGenie } from "./genie.ts";
import { DEFAULT_MODEL, resolveModel } from "./models.ts";

for (const name of [".env.local", ".env"]) {
  const path = fileURLToPath(new URL(`../../../${name}`, import.meta.url));
  if (existsSync(path)) process.loadEnvFile(path);
}

const baseUrl = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const profile = process.argv[3] ?? '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}';
const dim = (text: string) => `\x1b[2m${text}\x1b[0m`;
const short = (value: unknown) => {
  const text = JSON.stringify(value);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
};

/** One line instead of a stack trace: the provider's own message and status. */
const describe = (error: unknown): string => {
  const last = (error as { lastError?: unknown })?.lastError ?? error;
  const { statusCode, message } = (last ?? {}) as { statusCode?: number; message?: string };
  return `${statusCode ? `${statusCode}: ` : ""}${message ?? String(last)}`;
};

const tokenResponse = await fetch(`${baseUrl}/api/eval/token`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: profile,
});
if (!tokenResponse.ok) throw new Error(`Could not get a test token: ${await tokenResponse.text()}`);
const { token } = (await tokenResponse.json()) as { token: string };

const genie = await createGenie({ baseUrl, token, model: resolveModel() });
console.log(dim(`Genie on ${baseUrl}, model ${process.env.GENIE_MODEL || DEFAULT_MODEL}, profile ${profile}. Ctrl+C to quit.`));

const input = createInterface({ input: process.stdin, output: process.stdout });
const messages: ModelMessage[] = [];
for (;;) {
  const text = (await input.question("\nyou> ")).trim();
  if (!text) continue;
  const before = messages.length;
  messages.push({ role: "user", content: text });
  const started = performance.now();
  try {
    const result = await genie.reply(messages);
    process.stdout.write("genie> ");
    let failed: unknown;
    for await (const part of result.fullStream) {
      if (part.type === "text-delta") process.stdout.write(part.text);
      else if (part.type === "tool-call") process.stdout.write(dim(`\n  → ${part.toolName} ${short(part.input)}\n`));
      else if (part.type === "tool-result") process.stdout.write(dim(`  ← ${short(part.output)}\n`));
      else if (part.type === "tool-error") process.stdout.write(dim(`  ← error: ${short(part.error)}\n`));
      else if (part.type === "tool-output-denied") process.stdout.write(dim(`  ← denied: ${part.toolName}\n`));
      else if (part.type === "error") failed = part.error;
    }
    if (failed) throw failed;
    messages.push(...(await result.responseMessages));
    const usage = await result.totalUsage;
    console.log(dim(`\n  (${Math.round(performance.now() - started)} ms, ${usage.inputTokens ?? "?"} in / ${usage.outputTokens ?? "?"} out tokens)`));
  } catch (error) {
    // Forget the failed turn so the same message can simply be sent again.
    messages.length = before;
    console.log(`\n[model error] ${describe(error)} Send the message again, or set GENIE_MODEL to another model.`);
  }
}
