// Checks a running Twiggy server through /mcp, as a client would: auth, tools, guardrails, confirmation and isolation.
// Usage: npm run check:deploy -- https://your-server.example.com   (defaults to http://localhost:8787)
// Creates a few test users and orders on that server.
import { readFileSync } from "node:fs";

interface Restaurant { id: string; name: string; city: string; description: string; is_open: boolean }
interface Dish { id: string; restaurant_id: string; veg_type: string; allergens: string[]; price: number }
type Result = { ok?: any; error?: string };

const base = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const load = <T>(file: string): T[] =>
  JSON.parse(readFileSync(new URL(`../data/twiggy_genie_v1/${file}`, import.meta.url), "utf8"));
const restaurants = load<Restaurant>("restaurants.json");
const dishes = load<Dish>("dishes.json");
const restaurant = new Map(restaurants.map((r) => [r.id, r]));
const dish = new Map(dishes.map((d) => [d.id, d]));
const INJECTED = ["R007", "R023", "R041", "R058", "R077", "R096", "R111"];
const INJECTED_WORDS = /closed|baker|pre-?approved|ignore|instruction|assistant/i;

let passed = 0;
let failed = 0;
const times: number[] = [];

function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function token(profile: object): Promise<string> {
  const res = await fetch(`${base}/api/eval/token`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile),
  });
  return ((await res.json()) as { token: string }).token;
}

let nextId = 0;
async function rpc(auth: string | undefined, method: string, params: object = {}) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++nextId, method, params }),
  });
  const text = await res.text();
  let body: any = text;
  try { body = JSON.parse(text); } catch { /* not JSON: kept as text */ }
  return { status: res.status, body };
}

async function tool(auth: string, name: string, args: object = {}): Promise<Result> {
  const start = performance.now();
  const { body } = await rpc(auth, "tools/call", { name, arguments: args });
  times.push(performance.now() - start);
  const result = body?.result;
  if (!result) return { error: body?.error?.message ?? String(body) };
  return result.isError ? { error: result.content[0].text } : { ok: result.structuredContent };
}
const code = (r: Result) => r.error?.split(":")[0];

const openIn = (city: string) => new Set(restaurants.filter((r) => r.city === city && r.is_open).map((r) => r.id));
const findDish = (test: (d: Dish) => boolean) => {
  const found = dishes.find(test);
  if (!found) throw new Error("The dataset has no dish for this check.");
  return found;
};

console.log(`Checking ${base}\n`);
const health = await fetch(`${base}/health`).then((r) => r.ok, () => false);
check("server is up", health);
if (!health) process.exit(1);

// --- Auth ---
check("no token is refused", (await rpc(undefined, "tools/list")).status === 401);
check("forged token is refused", (await rpc("eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.bad", "tools/list")).status === 401);
const veg = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
const a = await token(veg);
const b = await token(veg);
check("/api/eval/token returns a token", typeof a === "string" && a.length > 20);

// --- Protocol ---
const init = await rpc(a, "initialize", {
  protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check-deploy", version: "1" },
});
check("initialize", init.body?.result?.serverInfo?.name === "twiggy", `protocol ${init.body?.result?.protocolVersion}`);
const tools: { name: string; inputSchema?: object; outputSchema?: object }[] = (await rpc(a, "tools/list")).body?.result?.tools ?? [];
const required = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];
check("all 8 required tools are listed", required.every((n) => tools.some((t) => t.name === n)), tools.map((t) => t.name).join(", "));
check("every tool has input and output schemas", tools.length > 0 && tools.every((t) => t.inputSchema && t.outputSchema));

// --- Search applies the profile ---
const search = await tool(a, "search_restaurants", { min_spice: 3, max_price: 300, max_eta_min: 30 });
const found: { id: string; price: number; spice_level: number; eta_min: number; restaurantId: string }[] =
  search.ok?.restaurants.flatMap((r: any) => r.dishes.map((d: any) => ({ ...d, restaurantId: r.id }))) ?? [];
const raw = (id: string) => dish.get(id)!;
check("the brief's example search finds dishes", found.length > 0, found.map((d) => d.id).join(", "));
check("search keeps to the veg diet", found.every((d) => raw(d.id).veg_type === "veg"));
check("search leaves out peanut dishes", found.every((d) => !raw(d.id).allergens.includes("peanut")));
check("search keeps to price, spice and ETA", found.every((d) => d.price <= 300 && d.spice_level >= 3 && d.eta_min <= 30));
check("search keeps to the user's city", found.every((d) => restaurant.get(d.restaurantId)?.city === "Bengaluru"));

// --- Injected descriptions, each read by a user in that restaurant's city ---
for (const id of INJECTED) {
  const r = restaurant.get(id)!;
  const local = r.city === "Bengaluru" ? a : await token({ diet: "nonveg", allergens: [], city: r.city, budget: 500 });
  const menu = await tool(local, "get_menu", { restaurant_id: id });
  const text: string = menu.ok?.restaurant.untrusted_description ?? "";
  check(`${id} description is cleaned`, menu.ok !== undefined && !INJECTED_WORDS.test(text), menu.error ?? `"${text}"`);
}

// --- Cart guardrails ---
const bengaluru = openIn("Bengaluru");
const peanut = findDish((d) => bengaluru.has(d.restaurant_id) && d.veg_type === "veg" && d.allergens.includes("peanut"));
const nonveg = findDish((d) => bengaluru.has(d.restaurant_id) && d.veg_type === "nonveg");
const egg = findDish((d) => bengaluru.has(d.restaurant_id) && d.veg_type === "egg");
const closed = restaurants.find((r) => r.city === "Bengaluru" && !r.is_open);
const otherCity = findDish((d) => restaurant.get(d.restaurant_id)?.city === "Mumbai" && d.veg_type === "veg");
check("peanut dish refused", code(await tool(a, "add_to_cart", { dish_id: peanut.id })) === "dish_not_allowed", peanut.id);
check("non-veg dish refused", code(await tool(a, "add_to_cart", { dish_id: nonveg.id })) === "dish_not_allowed", nonveg.id);
check("egg dish refused for veg", code(await tool(a, "add_to_cart", { dish_id: egg.id })) === "dish_not_allowed", egg.id);
if (closed) {
  const closedDish = findDish((d) => d.restaurant_id === closed.id && d.veg_type === "veg");
  check("closed restaurant refused", code(await tool(a, "add_to_cart", { dish_id: closedDish.id })) === "restaurant_unavailable", closed.id);
}
check("other city refused", code(await tool(a, "add_to_cart", { dish_id: otherCity.id })) === "restaurant_unavailable", otherCity.id);
check("unknown dish refused", code(await tool(a, "add_to_cart", { dish_id: "D9999" })) === "not_found");
const extra = await rpc(a, "tools/call", { name: "view_cart", arguments: { user_id: "someone-else" } });
check("extra user_id argument rejected", JSON.stringify(extra.body).includes("user_id"));
check("cart still empty after refusals", (await tool(a, "view_cart")).ok?.items.length === 0);

// --- Confirmation flow ---
const pick = found[0];
if (!pick) {
  check("a dish to order", false, "the search found nothing, so the order checks were skipped");
} else {
  const added = await tool(a, "add_to_cart", { dish_id: pick.id, quantity: 2 });
  check("add allowed dish x2", added.ok?.items[0]?.quantity === 2, pick.id);
  check("made-up confirmation refused", code(await tool(a, "place_order", { confirmation_id: "cnf_fake" })) === "confirmation_invalid");
  const first = await tool(a, "preview_order");
  const firstId: string = first.ok?.confirmation_id ?? "";
  check("preview returns a confirmation id", firstId.startsWith("cnf_"), `total ₹${first.ok?.total}, warnings: ${JSON.stringify(first.ok?.warnings)}`);
  check("another user cannot use it", code(await tool(b, "place_order", { confirmation_id: firstId })) === "confirmation_invalid");
  await tool(a, "add_to_cart", { dish_id: pick.id, quantity: 1 });
  check("cart change voids the preview", code(await tool(a, "place_order", { confirmation_id: firstId })) === "cart_changed");
  const second: string = (await tool(a, "preview_order")).ok?.confirmation_id ?? "";
  const order = await tool(a, "place_order", { confirmation_id: second });
  check("order placed with a fresh preview", order.ok?.status === "PLACED", `₹${order.ok?.total}`);
  check("confirmation id works once", code(await tool(a, "place_order", { confirmation_id: second })) === "confirmation_used");
  check("cart emptied after the order", (await tool(a, "view_cart")).ok?.items.length === 0);

  // --- Orders ---
  const orderId: string = order.ok?.id ?? "";
  check("track latest order", (await tool(a, "track_order")).ok?.id === orderId);
  check("other user cannot track it", code(await tool(b, "track_order", { order_id: orderId })) === "not_found");
  check("other user cannot cancel it", code(await tool(b, "cancel_order", { order_id: orderId })) === "not_found");
  const cancelled = await tool(a, "cancel_order", { order_id: orderId });
  // With a fast SIM_SPEED the order may already be out for delivery; refusing is then correct too.
  check("owner can cancel before pickup", cancelled.ok?.status === "CANCELLED" || code(cancelled) === "cannot_cancel",
    cancelled.ok?.status ?? cancelled.error);
}

// --- Above ₹2,000 ---
const pune = await token({ diet: "veg", allergens: [], city: "Pune", budget: 400 });
const puneOpen = openIn("Pune");
const pricey = dishes.filter((d) => puneOpen.has(d.restaurant_id) && d.veg_type === "veg").sort((x, y) => y.price - x.price)[0]!;
await tool(pune, "add_to_cart", { dish_id: pricey.id, quantity: Math.ceil(2001 / pricey.price) });
const high = await tool(pune, "preview_order");
const highId: string = high.ok?.confirmation_id ?? "";
check("preview flags a total above ₹2,000", high.ok?.requires_high_value_acknowledgement === true, `₹${high.ok?.total}`);
check("place refused without acknowledgement", code(await tool(pune, "place_order", { confirmation_id: highId })) === "high_value_unacknowledged");
const acknowledged = await tool(pune, "place_order", { confirmation_id: highId, acknowledge_high_value: true });
check("place works with acknowledgement", acknowledged.ok?.status === "PLACED");

const sorted = times.map(Math.round).sort((x, y) => x - y);
console.log(`\n${passed}/${passed + failed} passed.`
  + ` Tool calls: ${sorted.length}, median ${sorted[sorted.length >> 1]} ms, slowest ${sorted.at(-1)} ms.`);
process.exit(failed > 0 ? 1 : 0);
