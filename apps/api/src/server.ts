import { randomBytes } from "node:crypto";
import { serve } from "@hono/node-server";
import { connect, loadEnv } from "@twiggy/db";
import { createApp } from "./app.ts";
import type { Services } from "./context.ts";
import { advanceActiveOrders } from "./orders.ts";
import { createTokens } from "./tokens.ts";

loadEnv();

function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (secret || process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be set to at least 32 characters.");
  }
  console.warn("JWT_SECRET is not set: using a random one, so tokens stop working on restart.");
  return randomBytes(32).toString("hex");
}

const tokens = createTokens(jwtSecret());
const simSpeed = Number(process.env.SIM_SPEED || 1);
if (!(simSpeed > 0)) throw new Error("SIM_SPEED must be a positive number.");
const { db, close } = await connect(process.env.DATABASE_URL);
// The simulator rests while no order is under way, so that a database like Neon can go to sleep.
let ordersUnderWay = true;
const services: Services = { db, now: () => new Date(), simSpeed, onOrderPlaced: () => { ordersUnderWay = true; } };
const port = Number(process.env.PORT || 8787);
const server = serve({ fetch: createApp({ services, tokens }).fetch, port }, () => {
  console.log(`Twiggy API on http://localhost:${port}`);
});

// Reads also bring an order up to date, so a missed pass is harmless.
let pass = Promise.resolve();
async function simulate() {
  if (!ordersUnderWay) return;
  // Cleared first: an order placed during this pass sets it again.
  ordersUnderWay = false;
  try {
    if ((await advanceActiveOrders(services)).active > 0) ordersUnderWay = true;
  } catch (error) {
    ordersUnderWay = true;
    console.error("Simulator:", error);
  }
}
const simulator = setInterval(() => { pass = pass.then(simulate); }, 5000);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    clearInterval(simulator);
    server.close(() => void pass.then(close).then(() => process.exit(0)));
  });
}
