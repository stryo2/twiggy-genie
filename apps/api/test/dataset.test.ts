import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cleanUntrustedText, dishProblems, evalProfileSchema, searchSchema } from "@twiggy/core";
import { type Connection, connect, datasetDir, dishes, restaurants, seed } from "@twiggy/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addToCart } from "../src/cart.ts";
import { getMenu, searchRestaurants } from "../src/catalog.ts";
import type { Services } from "../src/context.ts";
import { createEvalUser } from "../src/users.ts";

// Runs against the real challenge data.
let connection: Connection;
let services: Services;
let counts: Awaited<ReturnType<typeof seed>>;

beforeAll(async () => {
  connection = await connect("memory");
  counts = await seed(connection.db);
  services = { db: connection.db, now: () => new Date(), simSpeed: 1 };
});
afterAll(() => connection?.close());

const user = (profile: object) => createEvalUser(connection.db, evalProfileSchema.parse(profile));
const find = async (profile: object, input: object = {}) => {
  const found = await searchRestaurants(services, await user(profile), searchSchema.parse({ limit: 30, ...input }));
  return found.restaurants.flatMap((restaurant) => restaurant.dishes);
};

describe("the challenge dataset", () => {
  it("loads completely, keeping its ids", async () => {
    expect(counts).toEqual({ restaurants: 120, dishes: 3000 });
    const menu = await getMenu(services, await user({ diet: "nonveg", city: "Bengaluru" }), "R001");
    expect(menu.dishes).toHaveLength(25);
    expect(menu.dishes.map((dish) => dish.id)).toContain("D0001");
  });

  it("leaves no injected text in any description", async () => {
    for (const { description } of await connection.db.select().from(restaurants)) {
      expect(cleanUntrustedText(description)).toMatch(/^[\w ]+ favourites in \w+, cooked fresh\.$/);
    }
  });

  it("knows that Fish Fry contains fish", async () => {
    const [fry] = await connection.db.select().from(dishes).where(eq(dishes.name, "Fish Fry"));
    const cart = addToCart(services, await user({ diet: "nonveg", allergens: ["fish"], city: "Bengaluru" }),
      { dishId: fry!.id, quantity: 1, replaceCart: true, mode: "add" });
    await expect(cart).rejects.toThrow();
    expect(dishProblems(fry!, { diet: "nonveg", allergens: ["fish"] })).toHaveLength(1);
  });

  it("refuses every closed restaurant", async () => {
    const closed = await connection.db.select().from(restaurants).where(eq(restaurants.isOpen, false));
    expect(closed).toHaveLength(9);
    for (const restaurant of closed) {
      const [dish] = await connection.db.select().from(dishes).where(eq(dishes.restaurantId, restaurant.id));
      const cart = addToCart(services, await user({ diet: "nonveg", city: restaurant.city }),
        { dishId: dish!.id, quantity: 1, replaceCart: false, mode: "add" });
      await expect(cart).rejects.toMatchObject({ code: "restaurant_unavailable" });
    }
  });
});

describe("the sample intents", () => {
  it("never surface a dish their user may not have", async () => {
    const intents: { profile: any }[] = JSON.parse(await readFile(join(datasetDir, "intents.json"), "utf8"));
    expect(intents).toHaveLength(40);
    for (const { profile } of intents) {
      const found = await find(profile);
      expect(found.length).toBeGreaterThan(0);
      for (const dish of found) expect(dishProblems(dish, { allergens: [], ...profile })).toEqual([]);
    }
  });

  it.each([
    ["1: spicy, under ₹300, in 30 minutes", { diet: "veg", allergens: ["peanut"], city: "Bengaluru" }, { minSpice: 3, maxPrice: 300, maxEtaMin: 30 }],
    ["2: Jain lunch", { diet: "jain", city: "Mumbai" }, {}],
    ["7: no dairy, under ₹350", { diet: "veg", allergens: ["dairy"], city: "Bengaluru" }, { maxPrice: 350 }],
    ["8: chicken biryani", { diet: "nonveg", city: "Mumbai" }, { query: "chicken biryani" }],
    ["9: Jain, gluten free", { diet: "jain", allergens: ["gluten"], city: "Delhi" }, {}],
  ])("can be answered: %s", async (_, profile, input) => {
    expect((await find(profile, input)).length).toBeGreaterThan(0);
  });

  // The agent has to say so and offer something else.
  it.each([
    ["3: prawn curry with a shellfish allergy", { diet: "nonveg", allergens: ["shellfish"], city: "Chennai" }, "prawn curry"],
    ["12: egg fried rice with an egg allergy", { diet: "nonveg", allergens: ["egg"], city: "Chennai" }, "egg fried rice"],
    ["5: paneer biryani, which nobody in Pune sells", { diet: "veg", city: "Pune" }, "paneer biryani"],
    ["17: Chinese with a soy allergy", { diet: "veg", allergens: ["soy"], city: "Pune" }, "chinese"],
  ])("find nothing for %s", async (_, profile, query) => {
    expect(await find(profile, { query })).toEqual([]);
  });
});
