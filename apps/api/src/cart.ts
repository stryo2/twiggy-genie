import type { addToCartSchema, Problem } from "@twiggy/core";
import { dishProblems, distanceKm, etaMinutes, MAX_QUANTITY } from "@twiggy/core";
import { cartItems, carts, type Db, dishes, restaurants } from "@twiggy/db";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { assertServes } from "./catalog.ts";
import { type Eater, loadEater, type Services } from "./context.ts";
import { AppError } from "./errors.ts";

/** Creates the cart if needed and locks it, so that one user's cart and order changes run one at a time. */
export async function lockCart(tx: Db, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

/** Reads the cart with current prices, and lists everything that would stop it from being ordered. */
export async function readCart(db: Db, eater: Eater) {
  const rows = await db
    .select({ quantity: cartItems.quantity, dish: dishes, restaurant: restaurants })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.userId, eater.userId))
    .orderBy(dishes.name, dishes.id);
  const restaurant = rows[0]?.restaurant;
  if (!restaurant) {
    return { restaurant: null, items: [], total: 0, prepMin: null, etaMin: null, problems: [] as Problem[] };
  }

  const problems = rows.flatMap(({ dish }) => dishProblems(dish, eater));
  if (!restaurant.isOpen) problems.push({ code: "restaurant_closed", message: `${restaurant.name} is closed right now.` });
  if (restaurant.city !== eater.city) {
    problems.push({ code: "out_of_area", message: `${restaurant.name} does not deliver to ${eater.city}.` });
  }
  const items = rows.map(({ dish, quantity }) => ({
    dishId: dish.id, name: dish.name, unitPrice: dish.price, quantity, lineTotal: dish.price * quantity,
  }));
  const prepMin = Math.max(...rows.map(({ dish }) => dish.prepTimeMin));
  return {
    restaurant: { id: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen },
    items,
    total: items.reduce((sum, item) => sum + item.lineTotal, 0),
    prepMin,
    etaMin: etaMinutes(prepMin, distanceKm(eater, restaurant)),
    problems,
  };
}
export type CartView = Awaited<ReturnType<typeof readCart>>;

export const viewCart = async ({ db }: Services, userId: string) => readCart(db, await loadEater(db, userId));

async function assertCanAdd(tx: Db, eater: Eater, dishId: string) {
  const [row] = await tx
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, dishId));
  if (!row) throw new AppError("not_found", "No such dish. Use a dish id from a search or a menu.");
  assertServes(row.restaurant, eater);
  if (!row.restaurant.isOpen) {
    throw new AppError("restaurant_unavailable", `${row.restaurant.name} is closed right now. Pick another restaurant.`);
  }
  const problems = dishProblems(row.dish, eater);
  if (problems.length > 0) {
    throw new AppError("dish_not_allowed", `${problems.map((p) => p.message).join(" ")} It was not added. Pick another dish.`);
  }
  return row;
}

export async function addToCart(services: Services, userId: string, input: z.output<typeof addToCartSchema>) {
  if (input.quantity === 0) return setQuantity(services, userId, input.dishId, 0);
  const { db, now } = services;
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    const eater = await loadEater(tx, userId, { lock: true });
    const { dish, restaurant } = await assertCanAdd(tx, eater, input.dishId);

    if (cart.restaurantId && cart.restaurantId !== restaurant.id) {
      if (!input.replaceCart) {
        throw new AppError("other_restaurant_in_cart",
          "The cart has dishes from another restaurant, and an order can only have one. Ask the user before replacing the cart.");
      }
      await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    }
    const line = and(eq(cartItems.userId, userId), eq(cartItems.dishId, dish.id));
    const [existing] = await tx.select().from(cartItems).where(line);
    const quantity = input.mode === "set" ? input.quantity : (existing?.quantity ?? 0) + input.quantity;
    if (quantity > MAX_QUANTITY) {
      throw new AppError("quantity_limit", `At most ${MAX_QUANTITY} of one dish; the cart already has ${existing?.quantity ?? 0}.`);
    }
    await tx.insert(cartItems).values({ userId, dishId: dish.id, quantity })
      .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity } });
    await tx.update(carts).set({ restaurantId: restaurant.id, updatedAt: now() }).where(eq(carts.userId, userId));
    return readCart(tx, eater);
  });
}

/** Sets an exact quantity; 0 removes the dish. Lowering always works, even if the dish is no longer allowed. */
export async function setQuantity({ db, now }: Services, userId: string, dishId: string, quantity: number) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    const eater = await loadEater(tx, userId, { lock: true });
    const line = and(eq(cartItems.userId, userId), eq(cartItems.dishId, dishId));
    const [existing] = await tx.select().from(cartItems).where(line);
    if (!existing) throw new AppError("not_found", "That dish is not in the cart.");
    if (quantity > existing.quantity) await assertCanAdd(tx, eater, dishId);
    if (quantity === 0) await tx.delete(cartItems).where(line);
    else await tx.update(cartItems).set({ quantity }).where(line);

    const view = await readCart(tx, eater);
    await tx.update(carts).set({ restaurantId: view.restaurant?.id ?? null, updatedAt: now() }).where(eq(carts.userId, userId));
    return view;
  });
}

export async function emptyCart(tx: Db, userId: string, at: Date) {
  await tx.delete(cartItems).where(eq(cartItems.userId, userId));
  await tx.update(carts).set({ restaurantId: null, updatedAt: at }).where(eq(carts.userId, userId));
}

export async function clearCart({ db, now }: Services, userId: string) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    await emptyCart(tx, userId, now());
    return readCart(tx, await loadEater(tx, userId));
  });
}
