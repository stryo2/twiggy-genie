import {
  addToCartSchema, credentialsSchema, evalProfileSchema, placeOrderSchema, profilePatchSchema, searchSchema,
  setQuantitySchema,
} from "@twiggy/core";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { addToCart, clearCart, setQuantity, viewCart } from "./cart.ts";
import { getMenu, searchRestaurants } from "./catalog.ts";
import type { Services } from "./context.ts";
import { AppError } from "./errors.ts";
import { handleMcp } from "./mcp.ts";
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder, usualDishes } from "./orders.ts";
import type { Tokens } from "./tokens.ts";
import { createEvalUser, type CurrentUser, getUser, logIn, signUp, updateProfile } from "./users.ts";

type Env = { Variables: { user: CurrentUser } };

async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> {
  const body: unknown = await c.req.json().catch(() => {
    throw new AppError("invalid_input", "The request body must be JSON.");
  });
  return check(schema, body);
}

function check<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new AppError("invalid_input", z.prettifyError(result.error));
  return result.data;
}

/** Turns query strings into the types that searchSchema expects; anything else is left for it to reject. */
function parseSearchQuery(query: Record<string, string | undefined>) {
  return Object.fromEntries(Object.entries(query).map(([key, value = ""]) => {
    if (key === "vegOnly" || key === "includeClosed") return [key, value === "true" ? true : value === "false" ? false : value];
    if (key === "excludeAllergens") return [key, value.split(",")];
    if (/^(min|max)|^limit$/.test(key)) return [key, value.trim() === "" ? value : Number(value)];
    return [key, value];
  }));
}

export function createApp({ services, tokens }: { services: Services; tokens: Tokens }) {
  const { db } = services;
  const app = new Hono<Env>();

  /** Identity comes only from the token, never from request input. */
  const requireUser = createMiddleware<Env>(async (c, next) => {
    const token = /^Bearer +(\S+)$/i.exec(c.req.header("Authorization") ?? "")?.[1];
    const userId = token ? await tokens.verify(token) : null;
    const user = userId ? await getUser(db, userId) : null;
    if (!user) {
      c.header("WWW-Authenticate", "Bearer");
      throw new AppError("unauthorized", "Send a valid token as 'Authorization: Bearer <token>'.");
    }
    c.set("user", user);
    await next();
  });

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status);
    }
    console.error(error);
    return c.json({ error: { code: "internal", message: "Something went wrong." } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: "not_found", message: "No such route." } }, 404));
  app.use(bodyLimit({
    maxSize: 100 * 1024,
    onError: (c) => c.json({ error: { code: "invalid_input", message: "The request body is too large." } }, 413),
  }));

  app.get("/health", (c) => c.json({ ok: true }));

  app.post("/api/auth/signup", async (c) => {
    const userId = await signUp(db, await readBody(c, credentialsSchema));
    return c.json({ token: await tokens.issue(userId) }, 201);
  });
  app.post("/api/auth/login", async (c) => {
    const userId = await logIn(db, await readBody(c, credentialsSchema));
    return c.json({ token: await tokens.issue(userId) });
  });

  // Required by the challenge. Open on purpose: it only ever creates a new, empty user.
  app.post("/api/eval/token", async (c) => {
    const userId = await createEvalUser(db, await readBody(c, evalProfileSchema));
    return c.json({ token: await tokens.issue(userId) });
  });

  app.get("/api/me", requireUser, (c) => c.json(c.get("user")));
  app.patch("/api/me/profile", requireUser, async (c) => {
    const patch = await readBody(c, profilePatchSchema);
    return c.json(await updateProfile(db, c.get("user").id, patch));
  });

  const userId = (c: Context<Env>) => c.get("user").id;

  app.get("/api/restaurants", requireUser, async (c) =>
    c.json(await searchRestaurants(services, userId(c), check(searchSchema, parseSearchQuery(c.req.query())))));
  app.get("/api/restaurants/:id/menu", requireUser, async (c) =>
    c.json(await getMenu(services, userId(c), c.req.param("id"))));

  app.get("/api/cart", requireUser, async (c) => c.json(await viewCart(services, userId(c))));
  app.delete("/api/cart", requireUser, async (c) => c.json(await clearCart(services, userId(c))));
  app.post("/api/cart/items", requireUser, async (c) =>
    c.json(await addToCart(services, userId(c), await readBody(c, addToCartSchema))));
  app.put("/api/cart/items/:dishId", requireUser, async (c) => {
    const { quantity } = await readBody(c, setQuantitySchema);
    return c.json(await setQuantity(services, userId(c), c.req.param("dishId"), quantity));
  });

  app.post("/api/orders/preview", requireUser, async (c) => c.json(await previewOrder(services, userId(c))));
  app.post("/api/orders", requireUser, async (c) =>
    c.json(await placeOrder(services, userId(c), await readBody(c, placeOrderSchema)), 201));
  app.get("/api/orders", requireUser, async (c) =>
    c.json(await listOrders(services, userId(c), Number(c.req.query("limit")) || 20)));
  app.get("/api/usual", requireUser, async (c) => c.json(await usualDishes(services, userId(c))));
  app.get("/api/orders/:id", requireUser, async (c) =>
    c.json(await trackOrder(services, userId(c), c.req.param("id"))));
  app.post("/api/orders/:id/cancel", requireUser, async (c) =>
    c.json(await cancelOrder(services, userId(c), c.req.param("id"))));

  // Any origin is safe here: access needs a bearer token, which browsers never attach by themselves.
  app.use("/mcp", cors({
    origin: "*",
    allowMethods: ["POST"],
    allowHeaders: ["Authorization", "Content-Type", "Accept", "Mcp-Protocol-Version", "Mcp-Session-Id", "Last-Event-ID"],
  }));
  app.post("/mcp", requireUser, (c) => handleMcp(services, userId(c), c.req.raw));
  // There are no sessions, so nothing to stream (GET) or end (DELETE). The MCP spec asks for a 405.
  app.all("/mcp", (c) => {
    c.header("Allow", "POST");
    return c.json({ error: { code: "method_not_allowed", message: "Send MCP messages with POST." } }, 405);
  });

  return app;
}
