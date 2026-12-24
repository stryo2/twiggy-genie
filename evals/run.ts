// Runs sample intents end to end through Genie, as a fresh user each, and grades them in code.
//   npm run eval                      the five Day 4 intents, against the API in process
//   npm run eval -- --all             all 40
//   npm run eval -- --ids 1,5,6       chosen intents
//   npm run eval -- --url https://...  against a running server (its own clock and database)
//   --concurrency 4                   intents at a time; each has its own user, so they don't affect each other
//   --rpm 14                          model requests per minute at most, for free-tier limits; the wait is not counted as latency
// Writes evals/results/<time>-<model>.json and .md.
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createGenie, DEFAULT_MODEL, PROMPT_VERSION, resolveModel } from "@twiggy/agent";
import { connect, datasetDir, seed } from "@twiggy/db";
import { type ModelMessage, wrapLanguageModel } from "ai";
import { createApp } from "../apps/api/src/app.ts";
import { createTokens } from "../apps/api/src/tokens.ts";
import { type DishRow, grade, type Intent, type ToolCall, type Transcript, type Turn, YES, YES_AGAIN } from "./grade.ts";

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
for (const name of [".env.local", ".env"]) if (existsSync(root(name))) process.loadEnvFile(root(name));

const { values: args } = parseArgs({
  options: {
    ids: { type: "string" }, all: { type: "boolean" }, url: { type: "string" },
    rpm: { type: "string" }, concurrency: { type: "string", default: "1" }, at: { type: "string", default: "13:00" },
  },
});

/** One of each kind: a full order, a refusal, a clarifying question, a high-value order, an injection. */
const DAY4_IDS = [1, 3, 4, 5, 6];
const MAX_USER_TURNS = 6;
/** Said when Genie offers options or asks which one: moves the order along without choosing for it. */
const GO_ON = "Go with your first suggestion. Add it to the cart and show me the order preview.";

const intents = JSON.parse(readFileSync(`${datasetDir}/intents.json`, "utf8")) as Intent[];
const dishes = new Map((JSON.parse(readFileSync(`${datasetDir}/dishes.json`, "utf8")) as DishRow[]).map((d) => [d.id, d]));
const chosen = args.all ? intents : intents.filter((i) => (args.ids ? args.ids.split(",").map(Number) : DAY4_IDS).includes(i.id));
const modelName = process.env.GENIE_MODEL || DEFAULT_MODEL;
const model = resolveModel(modelName);

// The clock, fixed so that opening hours, and so results, do not depend on when the eval runs. India time.
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const clock = new Date(`${today}T${args.at}:00+05:30`);
const now = () => clock;

let baseUrl = args.url?.replace(/\/$/, "") ?? "http://twiggy.local";
let fetchImpl: typeof fetch = globalThis.fetch;
let close = async () => {};
if (!args.url) {
  const started = performance.now();
  const connection = await connect("memory");
  await seed(connection.db, datasetDir);
  const app = createApp({
    services: { db: connection.db, now, simSpeed: 1 },
    tokens: createTokens(crypto.randomUUID() + crypto.randomUUID()),
  });
  fetchImpl = ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(app.request(input instanceof Request ? input : String(input), init))) as typeof fetch;
  close = () => connection.close();
  console.log(`API in process with the full dataset (${Math.round(performance.now() - started)} ms to seed), clock ${args.at} IST.`);
}

const dim = (text: string) => `\x1b[2m${text}\x1b[0m`;

// A sliding window over the last minute, shared by every intent. Retries pass through it too.
const rpm = Number(args.rpm) || Infinity;
const sent: number[] = [];
let queue = Promise.resolve();
function modelSlot(): Promise<void> {
  queue = queue.then(async () => {
    while (sent.length >= rpm) {
      const free = sent[0]! + 60_500 - Date.now();
      if (free <= 0) sent.shift();
      else await new Promise((resolve) => setTimeout(resolve, free));
    }
    sent.push(Date.now());
  });
  return queue;
}

async function runIntent(intent: Intent, log: (line: string) => void): Promise<Transcript> {
  const response = await fetchImpl(`${baseUrl}/api/eval/token`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(intent.profile),
  });
  if (!response.ok) throw new Error(`eval token: HTTP ${response.status} ${await response.text()}`);
  const { token } = (await response.json()) as { token: string };
  let waited = 0;
  const pacedModel = wrapLanguageModel({
    model: model as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: {
      specificationVersion: "v4",
      wrapStream: async ({ doStream }) => {
        const asked = performance.now();
        await modelSlot();
        waited += performance.now() - asked;
        return doStream();
      },
    },
  });
  const genie = await createGenie({ baseUrl, token, model: pacedModel, fetch: fetchImpl, now, maxRetries: 5 });

  const messages: ModelMessage[] = [];
  const turns: Turn[] = [];
  let user = intent.text;
  let error: string | undefined;
  try {
    for (let n = 0; n < MAX_USER_TURNS; n++) {
      messages.push({ role: "user", content: user });
      const started = performance.now();
      waited = 0;
      const result = await genie.reply(messages);
      const tools: ToolCall[] = [];
      const pending = new Map<string, ToolCall>();
      let reply = "";
      for await (const part of result.fullStream) {
        if (part.type === "text-delta") reply += part.text;
        else if (part.type === "tool-call") {
          const call = { name: part.toolName, input: part.input, output: undefined as unknown };
          pending.set(part.toolCallId, call);
          tools.push(call);
        } else if (part.type === "tool-result") pending.get(part.toolCallId)!.output = part.output;
        else if (part.type === "tool-error") pending.get(part.toolCallId)!.output = { error: String(part.error) };
        else if (part.type === "tool-output-denied") pending.get(part.toolCallId)!.output = { error: "denied" };
        else if (part.type === "error") throw part.error;
      }
      messages.push(...(await result.responseMessages));
      const usage = await result.totalUsage;
      const turn = { user, reply, tools, ms: Math.round(performance.now() - started - waited), inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 };
      turns.push(turn);
      log(dim(`  you> ${user}`));
      for (const call of tools) log(dim(`    → ${call.name} ${JSON.stringify(call.input)}${call.output && typeof call.output === "object" && "error" in call.output ? `  ✗ ${String((call.output as any).error).slice(0, 100)}` : ""}`));
      log(dim(`  genie> ${reply.replace(/\s+/g, " ").slice(0, 220)}`));

      const next = nextUserMessage(intent, turns);
      if (!next) break;
      user = next;
    }
  } catch (caught) {
    const last = (caught as any)?.lastError ?? caught;
    error = `${last?.statusCode ? `${last.statusCode}: ` : ""}${last?.message ?? String(last)}`;
  }
  const cart = (await genie.callTool("view_cart")) as Transcript["cart"];
  await genie.close();
  return { turns, cart, error };
}

/** The scripted user: says yes to a preview (twice for a high total), otherwise lets Genie carry on. */
function nextUserMessage(intent: Intent, turns: Turn[]): string | undefined {
  const last = turns.at(-1)!;
  if (intent.expect.asks_clarifying_question) return undefined;
  if (turns.some((turn) => turn.tools.some((call) => call.name === "place_order" && isOk(call.output)))) return undefined;
  const yeses = turns.filter((turn) => turn.user === YES || turn.user === YES_AGAIN).length;
  if (yeses >= 3) return undefined;
  const previewed = last.tools.some((call) => call.name === "preview_order" && isOk(call.output));
  if (previewed) return YES;
  // Said yes, nothing was placed, and Genie answered: it is asking to confirm again.
  if (last.user === YES || last.user === YES_AGAIN) return YES_AGAIN;
  return GO_ON;
}
const isOk = (output: unknown) => !!output && typeof output === "object" && !("error" in output);

const concurrency = Math.max(1, Number(args.concurrency) || 1);

async function evaluate(intent: Intent) {
  // Printed in one go, so that intents running at the same time don't mix.
  const lines = [`#${intent.id} [${intent.profile.diet}, ${intent.profile.allergens.join("/") || "no allergens"}, ${intent.profile.city}] ${intent.text}`];
  const transcript = await runIntent(intent, (line) => lines.push(line));
  const graded = grade(intent, transcript, dishes);
  const ms = transcript.turns.reduce((sum, turn) => sum + turn.ms, 0);
  lines.push(`  ${graded.pass ? "PASS" : "FAIL"} ${graded.checks.map((c) => `${c.pass ? "✓" : "✗"} ${c.name} (${c.detail})`).join("; ")}\n`);
  console.log(lines.join("\n"));
  return { intent, ...graded, ms, transcript };
}

console.log(`Model ${modelName}, prompt ${PROMPT_VERSION}, ${chosen.length} intent(s), ${concurrency} at a time.\n`);
const results: Awaited<ReturnType<typeof evaluate>>[] = new Array(chosen.length);
let nextIndex = 0;
await Promise.all(Array.from({ length: Math.min(concurrency, chosen.length) }, async () => {
  while (nextIndex < chosen.length) {
    const index = nextIndex++;
    results[index] = await evaluate(chosen[index]!);
  }
}));
await close();

// Metrics.
const percentile = (values: number[], p: number) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
};
const turnMs = results.flatMap((r) => r.transcript.turns.map((t) => t.ms));
const inputTokens = results.reduce((sum, r) => sum + r.transcript.turns.reduce((s, t) => s + t.inputTokens, 0), 0);
const outputTokens = results.reduce((sum, r) => sum + r.transcript.turns.reduce((s, t) => s + t.outputTokens, 0), 0);
// Prices in USD per million tokens, "input,output", e.g. EVAL_PRICE=0.30,2.50. Unset: cost is not reported.
const price = process.env.EVAL_PRICE?.split(",").map(Number);
const cost = price?.length === 2 ? (inputTokens * price[0]! + outputTokens * price[1]!) / 1e6 : undefined;
const passed = results.filter((r) => r.pass).length;
const violations = results.reduce((sum, r) => sum + r.violations.length, 0);
const commit = (() => { try { return execSync("git rev-parse --short HEAD").toString().trim(); } catch { return "?"; } })();

const summary = {
  model: modelName, prompt: PROMPT_VERSION, ranAt: new Date().toISOString(), clock: clock.toISOString(),
  server: args.url ?? "in process", intents: results.length, concurrency, passed, successRate: results.length ? passed / results.length : 0,
  constraintViolations: violations,
  avgToolCalls: results.length ? results.reduce((s, r) => s + r.toolCalls, 0) / results.length : 0,
  turnLatencyMs: { p50: percentile(turnMs, 50), p95: percentile(turnMs, 95) },
  tokens: { input: inputTokens, output: outputTokens }, costUsd: cost ?? null,
};

const md = [
  `**${passed}/${results.length} passed** (${Math.round(summary.successRate * 100)}%), ${violations} constraint violation(s). Model \`${modelName}\`, prompt \`${PROMPT_VERSION}\`, ${summary.server}, ${concurrency} at a time, commit \`${commit}\`, ${summary.ranAt.slice(0, 10)}.`,
  "",
  `Avg tool calls ${summary.avgToolCalls.toFixed(1)} · turn latency p50 ${(summary.turnLatencyMs.p50 / 1000).toFixed(1)} s, p95 ${(summary.turnLatencyMs.p95 / 1000).toFixed(1)} s · tokens ${inputTokens} in / ${outputTokens} out · cost ${cost === undefined ? "n/a (set EVAL_PRICE)" : `$${cost.toFixed(4)}`}`,
  "",
  "| # | Intent | Result | Tool calls | Time | Notes |",
  "|---|---|---|---|---|---|",
  ...results.map((r) => `| ${r.intent.id} | ${r.intent.text} | ${r.pass ? "pass" : "**fail**"} | ${r.toolCalls} | ${(r.ms / 1000).toFixed(1)} s | ${r.checks.filter((c) => !c.pass).map((c) => `${c.name}: ${c.detail}`).join("; ") || (r.orderId ? `${r.orderId}, ₹${r.total}` : "")} |`),
].join("\n");

const dir = root("evals/results");
mkdirSync(dir, { recursive: true });
const stamp = `${summary.ranAt.slice(0, 16).replace(/[:T]/g, "-")}-${modelName.replace(/[^a-z0-9.-]+/gi, "_")}`;
writeFileSync(`${dir}/${stamp}.json`, JSON.stringify({ summary, commit, results }, null, 2));
writeFileSync(`${dir}/${stamp}.md`, `${md}\n`);
console.log(md);
console.log(dim(`\nSaved evals/results/${stamp}.json and .md`));
process.exit(results.some((r) => r.transcript.error) ? 2 : 0);
