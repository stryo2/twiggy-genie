import { type Connection, connect, dishes, fixtureDir, orderPreviews, orders, restaurants, seed } from "@twiggy/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import type { Services } from "../src/context.ts";
import { advanceActiveOrders } from "../src/orders.ts";
import { createTokens } from "../src/tokens.ts";

let connection: Connection;
let services: Services;
let app: ReturnType<typeof createApp>;
let clock = new Date();
const wait = (minutes: number) => { clock = new Date(clock.getTime() + minutes * 60_000); };

beforeAll(async () => {
  connection = await connect("memory");
  services = { db: connection.db, now: () => clock, simSpeed: 1 };
  app = createApp({ services, tokens: createTokens("test-secret-that-is-long-enough-to-use") });
});
afterAll(() => connection?.close());
// Restores anything a test changed in the catalogue.
beforeEach(async () => {
  clock = new Date();
  await seed(connection.db, fixtureDir);
});

async function request(token: string | undefined, method: string, path: string, body?: unknown) {
  const response = await app.request(path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: (await response.json()) as any };
}

async function user(profile: Record<string, unknown> = {}) {
  const { body } = await request(undefined, "POST", "/api/eval/token", {
    diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, ...profile,
  });
  const call = (method: string, path: string, data?: unknown) => request(body.token, method, path, data);
  return {
    call,
    add: (dishId: string, quantity = 1, extra = {}) => call("POST", "/api/cart/items", { dishId, quantity, ...extra }),
    preview: () => call("POST", "/api/orders/preview"),
    place: (confirmationId: string, extra = {}) => call("POST", "/api/orders", { confirmationId, ...extra }),
    async search(query = "") {
      const result = await call("GET", `/api/restaurants?${query}`);
      expect(result.status).toBe(200);
      return result.body.restaurants.flatMap((r: any) => r.dishes.map((d: any) => d.id)).sort() as string[];
    },
  };
}
type User = Awaited<ReturnType<typeof user>>;

async function placed(someone: User, dishId = "fx-d4") {
  await someone.add(dishId);
  const result = await someone.place((await someone.preview()).body.confirmationId);
  expect(result.status).toBe(201);
  return result.body;
}
const code = (result: { body: any }) => result.body.error?.code;

describe("search", () => {
  it("applies the user's city, diet and allergens without being asked", async () => {
    expect(await (await user({ diet: "jain" })).search()).toEqual(["fx-d4", "fx-d5", "fx-d6"]);
    const veg = await (await user({ diet: "veg", allergens: ["peanuts", "milk"] })).search();
    expect(veg).toEqual(["fx-d10", "fx-d4"]);
  });
  it.each([
    ["maxPrice=200&minSpice=3", ["fx-d2"]],
    // Not the whole restaurant: its description says "noodles", but that text is untrusted and not searched.
    ["query=noodle", ["fx-d9"]],
    ["query=paneer", ["fx-d1"]],
    ["cuisine=gujarati&maxPrice=150", ["fx-d6", "fx-d7"]],
    ["minRating=4.5&vegOnly=true", ["fx-d1", "fx-d2", "fx-d4"]],
    ["excludeAllergens=groundnut,egg&cuisine=chinese", ["fx-d10"]],
    ["query=sushi", []],
  ])("filters by %s", async (query, expected) => {
    expect(await (await user()).search(query)).toEqual(expected);
  });
  it("filters by ETA, and ETA includes travel", async () => {
    const someone = await user();
    const { body } = await someone.call("GET", "/api/restaurants?maxEtaMin=25&sort=eta");
    const found = body.restaurants.flatMap((r: any) => r.dishes);
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThan(10);
    for (const dish of found) expect(dish.etaMin).toBeLessThanOrEqual(25);
    expect(found.find((d: any) => d.id === "fx-d4").etaMin).toBeGreaterThan(13);
  });
  it("hides closed restaurants unless asked", async () => {
    const someone = await user({ city: "Pune", diet: "veg" });
    expect(await someone.search()).toEqual([]);
    expect(await someone.search("includeClosed=true")).toEqual(["fx-d11"]);
  });
  it("strips injected instructions from descriptions", async () => {
    const { body } = await (await user()).call("GET", "/api/restaurants?cuisine=chinese");
    expect(body.restaurants[0].untrustedDescription).toBe("Great noodles.");
  });
  it("rejects bad or unknown filters", async () => {
    const someone = await user();
    for (const query of ["maxPrice=cheap", "maxPrice=", "vegOnly=maybe", "nonsense=1"]) {
      expect((await someone.call("GET", `/api/restaurants?${query}`)).status).toBe(400);
    }
  });
  it("needs a diet and a city first", async () => {
    const { body } = await request(undefined, "POST", "/api/auth/signup", { email: "new@example.com", password: "long enough" });
    expect(code(await request(body.token, "GET", "/api/restaurants"))).toBe("profile_incomplete");
  });
});

describe("menu", () => {
  it("separates what the user may not have, with reasons", async () => {
    const { body } = await (await user({ diet: "veg", allergens: ["peanut"] })).call("GET", "/api/restaurants/fx-r1/menu");
    expect(body.dishes.map((d: any) => d.id)).toEqual(["fx-d1", "fx-d4"]);
    expect(body.notAllowed.map((d: any) => d.id).sort()).toEqual(["fx-d2", "fx-d3"]);
  });
  it("reports unknown and out-of-city restaurants", async () => {
    const someone = await user();
    expect((await someone.call("GET", "/api/restaurants/nope/menu")).status).toBe(404);
    expect(code(await someone.call("GET", "/api/restaurants/fx-r5/menu"))).toBe("restaurant_unavailable");
  });
});

describe("cart", () => {
  it("adds, sums, changes and removes", async () => {
    const someone = await user();
    await someone.add("fx-d4");
    expect((await someone.add("fx-d4")).body.items[0].quantity).toBe(2);
    expect((await someone.add("fx-d1")).body.total).toBe(2 * 140 + 260);
    expect((await someone.call("PUT", "/api/cart/items/fx-d4", { quantity: 1 })).body.total).toBe(400);
    expect((await someone.call("PUT", "/api/cart/items/fx-d4", { quantity: 0 })).body.items).toHaveLength(1);
    expect((await someone.call("DELETE", "/api/cart")).body).toMatchObject({ items: [], total: 0 });
  });
  it.each([
    ["allergen by synonym", { allergens: ["groundnuts"] }, "fx-d8", "dish_not_allowed"],
    ["non-veg for a vegetarian", { diet: "veg" }, "fx-d3", "dish_not_allowed"],
    ["egg for a vegetarian", { diet: "veg" }, "fx-d9", "dish_not_allowed"],
    ["non-Jain veg for a Jain", { diet: "jain" }, "fx-d7", "dish_not_allowed"],
    ["closed restaurant", { city: "Pune" }, "fx-d11", "restaurant_unavailable"],
    ["another city", {}, "fx-d12", "restaurant_unavailable"],
    ["unknown dish", {}, "nope", "not_found"],
  ])("refuses: %s", async (_, profile, dishId, expected) => {
    const someone = await user(profile);
    expect(code(await someone.add(dishId))).toBe(expected);
    expect((await someone.call("GET", "/api/cart")).body.items).toEqual([]);
  });
  it("keeps to one restaurant unless told to replace", async () => {
    const someone = await user();
    await someone.add("fx-d4");
    expect(code(await someone.add("fx-d5"))).toBe("other_restaurant_in_cart");
    const { body } = await someone.add("fx-d5", 1, { replaceCart: true });
    expect(body.items.map((i: any) => i.dishId)).toEqual(["fx-d5"]);
  });
  it("limits quantity, and rejects fractions and negatives", async () => {
    const someone = await user();
    await someone.add("fx-d4", 15);
    expect(code(await someone.add("fx-d4", 6))).toBe("quantity_limit");
    for (const quantity of [0, -1, 1.5, 21]) expect((await someone.add("fx-d4", quantity)).status).toBe(400);
  });
  it("is separate for each user", async () => {
    const [a, b] = [await user(), await user()];
    await a.add("fx-d4");
    expect((await b.call("GET", "/api/cart")).body.items).toEqual([]);
    expect((await b.call("PUT", "/api/cart/items/fx-d4", { quantity: 0 })).status).toBe(404);
    expect((await request(undefined, "GET", "/api/cart")).status).toBe(401);
  });
  it("does not lose simultaneous adds", async () => {
    const someone = await user();
    await Promise.all(Array.from({ length: 5 }, () => someone.add("fx-d4")));
    expect((await someone.call("GET", "/api/cart")).body.items[0].quantity).toBe(5);
  });
});

describe("confirmation and ordering", () => {
  it("places exactly what was previewed, and empties the cart", async () => {
    const someone = await user();
    await someone.add("fx-d4", 2);
    const preview = (await someone.preview()).body;
    expect(preview).toMatchObject({ total: 280, overBudget: false, warnings: [] });
    const order = await someone.place(preview.confirmationId);
    expect(order.status).toBe(201);
    expect(order.body).toMatchObject({ status: "PLACED", total: 280, items: [{ dishId: "fx-d4", quantity: 2 }] });
    expect((await someone.call("GET", "/api/cart")).body.items).toEqual([]);
  });
  it("refuses forged, foreign, reused and expired ids", async () => {
    const [a, b] = [await user(), await user()];
    await a.add("fx-d4");
    await b.add("fx-d4");
    const id = (await a.preview()).body.confirmationId;
    expect(code(await a.place("cnf_made_up"))).toBe("confirmation_invalid");
    expect(code(await b.place(id))).toBe("confirmation_invalid");
    expect((await a.place(id)).status).toBe(201);
    await a.add("fx-d4");
    expect(code(await a.place(id))).toBe("confirmation_used");
    const late = (await a.preview()).body.confirmationId;
    wait(5);
    expect(code(await a.place(late))).toBe("confirmation_expired");
  });
  it("places one order when the same id is sent twice at once", async () => {
    const someone = await user();
    await someone.add("fx-d4");
    const id = (await someone.preview()).body.confirmationId;
    const results = await Promise.all([someone.place(id), someone.place(id)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const [preview] = await connection.db.select().from(orderPreviews).where(eq(orderPreviews.id, id));
    expect(await connection.db.select().from(orders).where(eq(orders.previewId, preview!.id))).toHaveLength(1);
  });
  it("needs a new preview after the cart, a price or the address changes", async () => {
    const changes: ((u: User) => Promise<unknown>)[] = [
      (u) => u.add("fx-d4"),
      () => connection.db.update(dishes).set({ price: 999 }).where(eq(dishes.id, "fx-d4")),
      (u) => u.call("PATCH", "/api/me/profile", { address: "Somewhere else" }),
    ];
    for (const change of changes) {
      const someone = await user();
      await someone.add("fx-d4");
      const id = (await someone.preview()).body.confirmationId;
      await change(someone);
      expect(code(await someone.place(id))).toBe("cart_changed");
    }
  });
  it("checks again at placement: closing, new allergens, new diet", async () => {
    const changes: [(u: User) => Promise<unknown>, string][] = [
      [() => connection.db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, "fx-r1")), "restaurant_unavailable"],
      [(u) => u.call("PATCH", "/api/me/profile", { allergens: ["paneer"] }), "dish_not_allowed"],
      [(u) => u.call("PATCH", "/api/me/profile", { diet: "jain" }), "dish_not_allowed"],
    ];
    for (const [change, expected] of changes) {
      await seed(connection.db, fixtureDir);
      const someone = await user();
      await someone.add("fx-d1");
      const id = (await someone.preview()).body.confirmationId;
      await change(someone);
      expect(code(await someone.place(id))).toBe(expected);
      expect(code(await someone.preview())).toBe(expected);
    }
  });
  it("warns over budget, and needs an acknowledgement above ₹2,000", async () => {
    const someone = await user({ city: "Pune" });
    await someone.add("fx-d13");
    const preview = (await someone.preview()).body;
    expect(preview).toMatchObject({ overBudget: true, requiresHighValueAcknowledgement: true });
    expect(code(await someone.place(preview.confirmationId))).toBe("high_value_unacknowledged");
    expect((await someone.place(preview.confirmationId, { acknowledgeHighValue: true })).status).toBe(201);
  });
  it("cannot preview an empty cart", async () => {
    expect(code(await (await user()).preview())).toBe("cart_empty");
  });
});

describe("the usual", () => {
  const usual = async (someone: User) => (await someone.call("GET", "/api/usual")).body.usual;

  it("lists the user's own dishes, most ordered first, without cancelled orders", async () => {
    const someone = await user();
    expect(await usual(someone)).toEqual([]);
    await placed(someone, "fx-d4");
    await placed(someone, "fx-d4");
    wait(1);
    await placed(someone, "fx-d6");
    const cancelled = await placed(someone, "fx-d10");
    await someone.call("POST", `/api/orders/${cancelled.id}/cancel`);
    expect(await usual(someone)).toEqual([
      expect.objectContaining({ dishId: "fx-d4", price: 140, timesOrdered: 2, restaurant: expect.objectContaining({ id: "fx-r1", isOpen: true }) }),
      expect.objectContaining({ dishId: "fx-d6", timesOrdered: 1 }),
    ]);
    expect(await usual(await user())).toEqual([]);
  });

  it("leaves out a dish that no longer fits the profile", async () => {
    const someone = await user();
    await placed(someone, "fx-d4");
    await someone.call("PATCH", "/api/me/profile", { allergens: ["mustard"] });
    expect(await usual(someone)).toEqual([]);
  });
});

describe("order lifecycle", () => {
  it("moves through every status as time passes", async () => {
    const someone = await user();
    const order = await placed(someone);
    const status = async () => (await someone.call("GET", `/api/orders/${order.id}`)).body.status;
    expect(await status()).toBe("PLACED");
    wait(0.5); expect(await status()).toBe("ACCEPTED");
    wait(0.5); expect(await status()).toBe("PREPARING");
    wait(9); expect(await status()).toBe("OUT_FOR_DELIVERY");
    wait(60);
    const { body } = await someone.call("GET", `/api/orders/${order.id}`);
    expect(body.history.map((h: any) => h.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });
  it("is also driven by the background simulator", async () => {
    const order = await placed(await user());
    wait(2);
    expect((await advanceActiveOrders(services)).moved).toBeGreaterThan(0);
    const [row] = await connection.db.select().from(orders).where(eq(orders.id, order.id));
    expect(row!.status).toBe("PREPARING");
    expect((await advanceActiveOrders(services)).moved).toBe(0);
  });
  it("cancels until pickup, and a cancelled order stays cancelled", async () => {
    const someone = await user();
    const [first, second] = [await placed(someone), await placed(someone)];
    expect((await someone.call("POST", `/api/orders/${first.id}/cancel`)).body.status).toBe("CANCELLED");
    wait(12);
    expect((await someone.call("GET", `/api/orders/${first.id}`)).body.status).toBe("CANCELLED");
    expect(code(await someone.call("POST", `/api/orders/${second.id}/cancel`))).toBe("cannot_cancel");
  });
  it("hides orders from other users", async () => {
    const [a, b] = [await user(), await user()];
    const order = await placed(a);
    expect((await b.call("GET", `/api/orders/${order.id}`)).status).toBe(404);
    expect((await b.call("POST", `/api/orders/${order.id}/cancel`)).status).toBe(404);
    expect((await b.call("GET", "/api/orders")).body.orders).toEqual([]);
    expect((await a.call("GET", "/api/orders")).body.orders).toHaveLength(1);
    expect((await a.call("GET", "/api/orders/not-a-uuid")).status).toBe(404);
  });
});
