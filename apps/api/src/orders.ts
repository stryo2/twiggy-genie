import { createHash, randomBytes } from "node:crypto";
import {
  canCancel, dishProblems, HIGH_VALUE_LIMIT, isFinal, ORDER_FLOW, orderSchedule, type placeOrderSchema,
} from "@twiggy/core";
import { type Db, dishes, orderEvents, orderItems, orderPreviews, orders, restaurants } from "@twiggy/db";
import { and, count, desc, eq, max, ne, notInArray } from "drizzle-orm";
import { z } from "zod";
import { type CartView, emptyCart, lockCart, readCart } from "./cart.ts";
import { type Eater, loadEater, type Services } from "./context.ts";
import { AppError } from "./errors.ts";

const PREVIEW_LIFETIME_MS = 5 * 60_000;

type Order = typeof orders.$inferSelect;

/** Covers everything the user agreed to: dishes, quantities, prices and where it goes. */
function hashCart(cart: CartView, eater: Eater) {
  const agreed = [
    cart.restaurant?.id,
    cart.items.map((item) => [item.dishId, item.quantity, item.unitPrice]),
    [eater.address, eater.city, eater.lat, eater.lng],
  ];
  return createHash("sha256").update(JSON.stringify(agreed)).digest("hex");
}

/** Runs at preview and again at placement, because restaurants, menus and profiles change in between. */
function assertOrderable(cart: CartView) {
  if (!cart.restaurant) throw new AppError("cart_empty", "The cart is empty.");
  const [first] = cart.problems;
  if (first) {
    const code = first.code === "allergen" || first.code === "diet" ? "dish_not_allowed" : "restaurant_unavailable";
    throw new AppError(code, cart.problems.map((problem) => problem.message).join(" "));
  }
  return { ...cart, restaurant: cart.restaurant, prepMin: cart.prepMin!, etaMin: cart.etaMin! };
}

export async function previewOrder({ db, now }: Services, userId: string) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    const eater = await loadEater(tx, userId, { lock: true });
    const cart = assertOrderable(await readCart(tx, eater));
    const id = `cnf_${randomBytes(24).toString("base64url")}`;
    const expiresAt = new Date(now().getTime() + PREVIEW_LIFETIME_MS);
    await tx.insert(orderPreviews).values({
      id, userId, cartHash: hashCart(cart, eater), total: cart.total, expiresAt, createdAt: now(),
    });

    const warnings: string[] = [];
    const over = eater.defaultBudget === null ? 0 : cart.total - eater.defaultBudget;
    if (over > 0) warnings.push(`The total is ₹${over} over the user's budget of ₹${eater.defaultBudget}.`);
    const requiresHighValueAcknowledgement = cart.total > HIGH_VALUE_LIMIT;
    if (requiresHighValueAcknowledgement) {
      warnings.push(`The total is above ₹${HIGH_VALUE_LIMIT}. Ask the user a second time before ordering.`);
    }
    return {
      confirmationId: id,
      expiresAt: expiresAt.toISOString(),
      restaurant: cart.restaurant,
      items: cart.items,
      total: cart.total,
      etaMin: cart.etaMin,
      address: eater.address,
      city: eater.city,
      overBudget: over > 0,
      requiresHighValueAcknowledgement,
      warnings,
    };
  });
}

export async function placeOrder(services: Services, userId: string, input: z.output<typeof placeOrderSchema>) {
  const order = await services.db.transaction(async (tx) => {
    const at = services.now();
    await lockCart(tx, userId);
    const eater = await loadEater(tx, userId, { lock: true });
    const [preview] = await tx.select().from(orderPreviews)
      .where(and(eq(orderPreviews.id, input.confirmationId), eq(orderPreviews.userId, userId)))
      .for("update");
    if (!preview) throw new AppError("confirmation_invalid", "Unknown confirmation id. Preview the order to get one.");
    if (preview.usedAt) throw new AppError("confirmation_used", "This confirmation id was already used, so the order exists. Do not order again.");
    if (preview.expiresAt <= at) throw new AppError("confirmation_expired", "This confirmation id has expired. Preview the order again.");

    const cart = assertOrderable(await readCart(tx, eater));
    if (hashCart(cart, eater) !== preview.cartHash) {
      throw new AppError("cart_changed", "The cart, a price or the address changed since the preview. Preview again and show the user.");
    }
    if (cart.total > HIGH_VALUE_LIMIT && !input.acknowledgeHighValue) {
      throw new AppError("high_value_unacknowledged",
        `The total of ₹${cart.total} is above ₹${HIGH_VALUE_LIMIT}. Ask the user again, then place it with the high-value acknowledgement.`);
    }

    const [order] = await tx.insert(orders).values({
      userId,
      restaurantId: cart.restaurant.id,
      previewId: preview.id,
      total: cart.total,
      address: eater.address,
      prepMin: cart.prepMin,
      etaMin: cart.etaMin,
      placedAt: at,
    }).returning();
    await tx.insert(orderItems).values(cart.items.map((item) => ({
      orderId: order!.id, dishId: item.dishId, name: item.name, unitPrice: item.unitPrice, quantity: item.quantity,
    })));
    await tx.insert(orderEvents).values({ orderId: order!.id, status: "PLACED", at });
    await tx.update(orderPreviews).set({ usedAt: at }).where(eq(orderPreviews.id, preview.id));
    await emptyCart(tx, userId, at);
    return orderView(tx, order!, services.simSpeed);
  });
  services.onOrderPlaced?.();
  return order;
}

async function orderView(db: Db, order: Order, simSpeed: number) {
  const [restaurant] = await db.select({ id: restaurants.id, name: restaurants.name })
    .from(restaurants).where(eq(restaurants.id, order.restaurantId));
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(orderItems.name);
  const events = await db.select().from(orderEvents).where(eq(orderEvents.orderId, order.id)).orderBy(orderEvents.at);
  return {
    id: order.id,
    status: order.status,
    restaurant: restaurant!,
    items: items.map(({ orderId: _, ...item }) => item),
    total: order.total,
    address: order.address,
    placedAt: order.placedAt.toISOString(),
    estimatedDeliveryAt:
      order.status === "CANCELLED" ? null : orderSchedule(order, simSpeed).at(-1)!.at.toISOString(),
    canCancel: canCancel(order.status),
    history: events.map((event) => ({ status: event.status, at: event.at.toISOString() })),
  };
}

/** The statuses the simulator has reached by now but the stored order has not. */
function dueSteps(order: Order, { now, simSpeed }: Services) {
  if (isFinal(order.status)) return [];
  const current = ORDER_FLOW.findIndex((status) => status === order.status);
  return orderSchedule(order, simSpeed).slice(current + 1).filter((step) => step.at <= now());
}

/** Brings a locked order up to date with the simulator. */
async function advance(tx: Db, order: Order, services: Services): Promise<Order> {
  const due = dueSteps(order, services);
  const last = due.at(-1);
  if (!last) return order;
  await tx.insert(orderEvents).values(due.map((step) => ({ orderId: order.id, ...step })));
  await tx.update(orders).set({ status: last.status }).where(eq(orders.id, order.id));
  return { ...order, status: last.status };
}

async function lockOrder(tx: Db, userId: string, orderId: string) {
  const [order] = z.uuid().safeParse(orderId).success
    ? await tx.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.userId, userId))).for("update")
    : [];
  if (!order) throw new AppError("not_found", "No such order.");
  return order;
}

export async function trackOrder(services: Services, userId: string, orderId: string) {
  return services.db.transaction(async (tx) => {
    const order = await advance(tx, await lockOrder(tx, userId, orderId), services);
    return orderView(tx, order, services.simSpeed);
  });
}

export async function cancelOrder(services: Services, userId: string, orderId: string) {
  return services.db.transaction(async (tx) => {
    const order = await advance(tx, await lockOrder(tx, userId, orderId), services);
    if (!canCancel(order.status)) {
      throw new AppError("cannot_cancel", `The order is ${order.status}, so it can no longer be cancelled.`);
    }
    await tx.update(orders).set({ status: "CANCELLED" }).where(eq(orders.id, order.id));
    await tx.insert(orderEvents).values({ orderId: order.id, status: "CANCELLED", at: services.now() });
    return orderView(tx, { ...order, status: "CANCELLED" }, services.simSpeed);
  });
}

export async function trackLatestOrder(services: Services, userId: string) {
  const [latest] = await services.db.select({ id: orders.id }).from(orders)
    .where(eq(orders.userId, userId)).orderBy(desc(orders.placedAt)).limit(1);
  if (!latest) throw new AppError("not_found", "The user has no orders yet.");
  return trackOrder(services, userId, latest.id);
}

/** Most recent first. */
export async function listOrders(services: Services, userId: string, limit = 20) {
  const rows = await services.db.select({ id: orders.id }).from(orders)
    .where(eq(orders.userId, userId)).orderBy(desc(orders.placedAt)).limit(Math.min(Math.max(1, limit), 20));
  const result = [];
  for (const { id } of rows) result.push(await trackOrder(services, userId, id));
  return { orders: result };
}

/** The dishes this user orders most, at today's prices. Leaves out any they may no longer have, or can't get in their city. */
export async function usualDishes({ db }: Services, userId: string) {
  const eater = await loadEater(db, userId);
  const rows = await db
    .select({ dish: dishes, restaurant: restaurants, timesOrdered: count() })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(dishes, eq(orderItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(and(eq(orders.userId, userId), ne(orders.status, "CANCELLED"), eq(restaurants.city, eater.city)))
    .groupBy(dishes.id, restaurants.id)
    .orderBy(desc(count()), desc(max(orders.placedAt)));
  return {
    usual: rows.filter(({ dish }) => dishProblems(dish, eater).length === 0).slice(0, 5)
      .map(({ dish, restaurant, timesOrdered }) => ({
        dishId: dish.id,
        name: dish.name,
        price: dish.price,
        restaurant: { id: restaurant.id, name: restaurant.name, isOpen: restaurant.isOpen },
        timesOrdered,
      })),
  };
}

/** One pass of the simulator over every active order. Returns how many moved and how many are still under way. */
export async function advanceActiveOrders(services: Services) {
  const active = await services.db.select().from(orders).where(notInArray(orders.status, ["DELIVERED", "CANCELLED"]));
  const due = active.filter((order) => dueSteps(order, services).length > 0);
  for (const { id, userId } of due) {
    await services.db.transaction(async (tx) => advance(tx, await lockOrder(tx, userId, id), services));
  }
  return { moved: due.length, active: active.length };
}
