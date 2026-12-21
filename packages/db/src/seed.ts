import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { allergensInName, normalizeAllergens } from "@twiggy/core";
import { getTableColumns, type SQL, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Db } from "./client.ts";
import { dishes, restaurants } from "./schema.ts";

export const datasetDir = fileURLToPath(new URL("../../../data/twiggy_genie_v1", import.meta.url));
/** Five made-up restaurants in the same format, for tests that need known numbers. */
export const fixtureDir = fileURLToPath(new URL("../fixtures", import.meta.url));

const rating = z.number().min(0).max(5);

const restaurantSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating,
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int(),
}).transform(({ open_hours, is_open, price_band, ...rest }) => ({
  ...rest, openHours: open_hours, isOpen: is_open, priceBand: price_band,
}));

// Every field is required: missing allergen data must fail the seed rather than look safe.
const dishSchema = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating,
}).transform((dish) => ({
  id: dish.id,
  restaurantId: dish.restaurant_id,
  name: dish.name,
  vegType: dish.veg_type,
  jainFriendly: dish.jain_friendly,
  spiceLevel: dish.spice_level,
  // The dataset has gaps: "Fish Fry" lists no allergens. The name fills them in.
  allergens: normalizeAllergens([...dish.allergens, ...allergensInName(dish.name)]),
  price: dish.price,
  prepTimeMin: dish.prep_minutes,
  rating: dish.rating,
}));

/** For an upsert: take every column from the new row. */
const fromNewRow = (table: PgTable) =>
  Object.fromEntries(Object.entries(getTableColumns(table))
    .filter(([key]) => key !== "id")
    .map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)])) as Record<string, SQL>;

/** Safe to re-run: existing rows are updated in place, so carts and orders survive. */
export async function seed(db: Db, dir = datasetDir) {
  const read = async (file: string): Promise<unknown> => JSON.parse(await readFile(join(dir, file), "utf8"));
  const restaurantRows = z.array(restaurantSchema).parse(await read("restaurants.json"));
  const dishRows = z.array(dishSchema).parse(await read("dishes.json"));
  await db.transaction(async (tx) => {
    await tx.insert(restaurants).values(restaurantRows)
      .onConflictDoUpdate({ target: restaurants.id, set: fromNewRow(restaurants) });
    for (let i = 0; i < dishRows.length; i += 500) {
      await tx.insert(dishes).values(dishRows.slice(i, i + 500))
        .onConflictDoUpdate({ target: dishes.id, set: fromNewRow(dishes) });
    }
  });
  return { restaurants: restaurantRows.length, dishes: dishRows.length };
}
