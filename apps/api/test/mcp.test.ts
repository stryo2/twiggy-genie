import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { type Connection, connect, dishes, fixtureDir, orders, seed } from "@twiggy/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";
import { createTokens } from "../src/tokens.ts";

let connection: Connection;
let app: ReturnType<typeof createApp>;
let clock = new Date();
const wait = (minutes: number) => { clock = new Date(clock.getTime() + minutes * 60_000); };

beforeAll(async () => {
  connection = await connect("memory");
  app = createApp({
    services: { db: connection.db, now: () => clock, simSpeed: 1 },
    tokens: createTokens("test-secret-that-is-long-enough-to-use"),
  });
});
afterAll(() => connection?.close());
beforeEach(async () => {
  clock = new Date();
  await seed(connection.db, fixtureDir);
});

/** A real MCP client, talking to the app without a network. */
async function mcpUser(profile: Record<string, unknown> = {}) {
  const response = await app.request("/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, ...profile }),
  });
  const { token } = (await response.json()) as { token: string };
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://twiggy.test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) => app.request(url.toString(), init as RequestInit),
  }));
  // Once the client knows the output schemas, it rejects any result that doesn't match them.
  const { tools } = await client.listTools();
  const raw = async (name: string, args = {}) => (await client.callTool({ name, arguments: args })) as any;
  return {
    client, tools, token, raw,
    async ok(name: string, args = {}) {
      const result = await raw(name, args);
      expect(result.isError, result.content[0]?.text).toBeFalsy();
      expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
      return result.structuredContent;
    },
    async refused(name: string, args = {}) {
      const result = await raw(name, args);
      expect(result.isError).toBe(true);
      return result.content[0].text as string;
    },
  };
}

const post = (headers: Record<string, string>, body: unknown = { jsonrpc: "2.0", id: 1, method: "tools/list" }) =>
  app.request("/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify(body),
  });

describe("the endpoint", () => {
  it("rejects missing and invalid tokens", async () => {
    const forged = await createTokens("another-secret-that-is-long-enough").issue(crypto.randomUUID());
    for (const headers of [{}, { Authorization: "Bearer nonsense" }, { Authorization: `Bearer ${forged}` }]) {
      const response = await post(headers as Record<string, string>);
      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toBe("Bearer");
    }
  });
  it("answers 405 to GET and DELETE, and lets browser clients in", async () => {
    for (const method of ["GET", "DELETE"]) expect((await app.request("/mcp", { method })).status).toBe(405);
    const preflight = await app.request("/mcp", {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:6274", "Access-Control-Request-Method": "POST" },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
  });
});

describe("tools", () => {
  it("offers the eight tools of the contract, typed and described", async () => {
    const { tools } = await mcpUser();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart",
    ]);
    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.outputSchema?.properties).not.toEqual({});
      for (const [name, field] of Object.entries(tool.inputSchema.properties ?? {})) {
        expect(name).toMatch(/^[a-z_]+$/);
        // quantity explains itself
        if (name !== "quantity") expect(field, `${tool.name}.${name}`).toHaveProperty("description");
      }
    }
    expect(tools.find((tool) => tool.name === "place_order")?.inputSchema.required).toEqual(["confirmation_id"]);
  });

  it("goes from a search to a cancelled order", async () => {
    const { ok } = await mcpUser({ diet: "veg", allergens: ["peanuts"] });
    const found = await ok("search_restaurants", { min_spice: 3, max_price: 300 });
    expect(found.applied_profile).toEqual({ city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 });
    const ids = found.restaurants.flatMap((r: any) => r.dishes.map((d: any) => d.id));
    expect(ids.sort()).toEqual(["fx-d1", "fx-d10"]);
    const menu = await ok("get_menu", { restaurant_id: "fx-r1" });
    expect(menu.not_allowed.map((d: any) => d.id).sort()).toEqual(["fx-d2", "fx-d3"]);

    await ok("add_to_cart", { dish_id: "fx-d1" });
    const preview = await ok("preview_order");
    expect(preview).toMatchObject({ total: 260, over_budget: false, items: [{ dish_id: "fx-d1", unit_price: 260 }] });
    const order = await ok("place_order", { confirmation_id: preview.confirmation_id });
    expect(order).toMatchObject({ status: "PLACED", total: 260 });
    expect((await ok("view_cart")).items).toEqual([]);
    wait(2);
    expect(await ok("track_order")).toMatchObject({ id: order.id, status: "PREPARING" });
    expect(await ok("cancel_order", { order_id: order.id })).toMatchObject({ status: "CANCELLED", estimated_delivery_at: null });
  });

  it("changes and removes dishes with mode 'set'", async () => {
    const { ok, refused } = await mcpUser();
    await ok("add_to_cart", { dish_id: "fx-d4" });
    await ok("add_to_cart", { dish_id: "fx-d1", mode: "set", quantity: 1 });
    expect((await ok("add_to_cart", { dish_id: "fx-d4", mode: "set", quantity: 3 })).total).toBe(3 * 140 + 260);
    expect((await ok("add_to_cart", { dish_id: "fx-d4", mode: "set", quantity: 0 })).items).toHaveLength(1);
    expect(await refused("add_to_cart", { dish_id: "fx-d1", quantity: 0 })).toContain("mode 'set'");
  });

  it("tracks only the user's own latest order", async () => {
    const [a, b] = [await mcpUser(), await mcpUser()];
    await a.ok("add_to_cart", { dish_id: "fx-d4" });
    const order = await a.ok("place_order", { confirmation_id: (await a.ok("preview_order")).confirmation_id });
    expect(await b.refused("track_order")).toContain("no orders");
    expect(await b.refused("track_order", { order_id: order.id })).toContain("not_found");
    expect(await b.refused("cancel_order", { order_id: order.id })).toContain("not_found");
  });
});

describe("guardrails through MCP", () => {
  it.each([
    ["an allergen", { allergens: ["groundnuts"] }, "fx-d8", /peanut/],
    ["a dish outside the diet", { diet: "veg" }, "fx-d3", /veg diet/],
    ["a closed restaurant", { city: "Pune" }, "fx-d11", /closed/],
  ])("refuses %s in either mode, with the reason", async (_, profile, dish_id, reason) => {
    const { refused, ok } = await mcpUser(profile);
    expect(await refused("add_to_cart", { dish_id })).toMatch(reason);
    expect(await refused("add_to_cart", { dish_id, mode: "set", quantity: 2 })).toMatch(reason);
    expect((await ok("view_cart")).items).toEqual([]);
  });

  it("never places an order without a valid, unexpired confirmation id of this user", async () => {
    const [a, b] = [await mcpUser(), await mcpUser()];
    await a.ok("add_to_cart", { dish_id: "fx-d4" });
    await b.ok("add_to_cart", { dish_id: "fx-d4" });
    const { confirmation_id } = await a.ok("preview_order");
    await a.refused("place_order");
    expect(await a.refused("place_order", { confirmation_id: "cnf_made_up" })).toContain("confirmation_invalid");
    expect(await b.refused("place_order", { confirmation_id })).toContain("confirmation_invalid");
    wait(6);
    expect(await a.refused("place_order", { confirmation_id })).toContain("confirmation_expired");
    const fresh = await a.ok("preview_order");
    await a.ok("add_to_cart", { dish_id: "fx-d4" });
    expect(await a.refused("place_order", { confirmation_id: fresh.confirmation_id })).toContain("cart_changed");
    const userOf = async (someone: typeof a) => {
      const response = await app.request("/api/me", { headers: { Authorization: `Bearer ${someone.token}` } });
      return ((await response.json()) as { id: string }).id;
    };
    for (const someone of [a, b]) {
      expect(await connection.db.select().from(orders).where(eq(orders.userId, await userOf(someone)))).toEqual([]);
    }
  });

  it("asks again above ₹2,000", async () => {
    const { ok, refused } = await mcpUser({ city: "Pune" });
    await ok("add_to_cart", { dish_id: "fx-d13" });
    const { confirmation_id, warnings } = await ok("preview_order");
    expect(warnings).toHaveLength(2);
    expect(await refused("place_order", { confirmation_id })).toContain("high_value_unacknowledged");
    await ok("place_order", { confirmation_id, acknowledge_high_value: true });
  });

  it("does not pass on injected instructions, and never lets arguments choose a user", async () => {
    const { ok, refused } = await mcpUser();
    const found = await ok("search_restaurants", { cuisine: "chinese" });
    expect(found.restaurants[0].untrusted_description).toBe("Great noodles.");
    expect(await refused("view_cart", { user_id: "someone-else" })).toContain("user_id");
  });

  it("hides the details of unexpected errors", async () => {
    const { refused } = await mcpUser();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // A row the output schema refuses.
    await connection.db.update(dishes).set({ rating: NaN }).where(eq(dishes.restaurantId, "fx-r1"));
    const text = await refused("get_menu", { restaurant_id: "fx-r1" });
    expect(text).toBe("internal: Something went wrong. Try again.");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
