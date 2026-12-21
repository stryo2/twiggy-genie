import { sql } from "drizzle-orm";
import {
  boolean, check, doublePrecision, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid,
} from "drizzle-orm/pg-core";

// Money is always whole rupees.

export const dietEnum = pgEnum("diet", ["veg", "jain", "eggetarian", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED",
]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const ownerId = () => uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Both null for users created by /api/eval/token, who therefore cannot log in.
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  createdAt: createdAt(),
});

export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  // Null until the user chooses. Ordering must be refused while it is null.
  diet: dietEnum("diet"),
  allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  defaultBudget: integer("default_budget"),
  address: text("address"),
  city: text("city"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
});

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  // Untrusted: some descriptions contain prompt injections.
  description: text("description").notNull().default(""),
  cuisine: text("cuisine").notNull(),
  city: text("city").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  // Shown to users only. Whether a restaurant takes orders is decided by is_open.
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
}, (t) => [index("restaurants_city_idx").on(t.city)]);

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  vegType: vegTypeEnum("veg_type").notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: text("allergens").array().notNull(),
  price: integer("price").notNull(),
  prepTimeMin: integer("prep_time_min").notNull(),
  rating: doublePrecision("rating").notNull(),
}, (t) => [
  index("dishes_restaurant_idx").on(t.restaurantId),
  check("dishes_price_positive", sql`${t.price} > 0`),
]);

// The primary key gives each user exactly one cart.
export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cartItems = pgTable("cart_items", {
  userId: uuid("user_id").notNull().references(() => carts.userId, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  quantity: integer("quantity").notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.dishId] }),
  check("cart_items_quantity_positive", sql`${t.quantity} > 0`),
]);

// The id is the confirmation id that place_order requires.
export const orderPreviews = pgTable("order_previews", {
  id: text("id").primaryKey(),
  userId: ownerId(),
  cartHash: text("cart_hash").notNull(),
  total: integer("total").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("order_previews_user_idx").on(t.userId)]);

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: ownerId(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  // Unique, so the database itself refuses a second order for one confirmation id.
  previewId: text("preview_id").notNull().unique().references(() => orderPreviews.id),
  status: orderStatusEnum("status").notNull().default("PLACED"),
  total: integer("total").notNull(),
  address: text("address"),
  // Longest prep time in the order. With etaMin it drives the status simulator.
  prepMin: integer("prep_min").notNull(),
  etaMin: integer("eta_min").notNull(),
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("orders_user_idx").on(t.userId, t.placedAt)]);

// Name and price are copied so that later menu changes don't rewrite history.
export const orderItems = pgTable("order_items", {
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  name: text("name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  quantity: integer("quantity").notNull(),
}, (t) => [primaryKey({ columns: [t.orderId, t.dishId] })]);

export const orderEvents = pgTable("order_events", {
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  status: orderStatusEnum("status").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  detail: jsonb("detail"),
}, (t) => [primaryKey({ columns: [t.orderId, t.status] })]);
