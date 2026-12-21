import { z } from "zod";
import { allergensSchema } from "./profile.ts";

export const MAX_QUANTITY = 20;

export const searchSchema = z.strictObject({
  query: z.string().trim().max(100).optional()
    .describe("Words to find in dish names, cuisines or restaurant names, e.g. 'paneer'."),
  cuisine: z.string().trim().max(60).optional().describe("The restaurant's cuisine, e.g. 'Chinese'."),
  vegOnly: z.boolean().optional().describe("Only vegetarian dishes. The user's own diet always applies as well."),
  maxPrice: z.number().positive().optional().describe("Highest price of one dish, in rupees."),
  minRating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating."),
  maxEtaMin: z.number().positive().optional().describe("Longest delivery time, in minutes."),
  minSpice: z.number().int().min(0).max(5).optional().describe("Lowest spice level, 0 to 5. 3 or more is spicy."),
  maxSpice: z.number().int().min(0).max(5).optional().describe("Highest spice level, 0 to 5."),
  excludeAllergens: allergensSchema.optional().describe("Allergens to avoid on top of the user's saved ones."),
  includeClosed: z.boolean().default(false).describe("Also show restaurants that can't take orders now."),
  sort: z.enum(["rating", "eta", "price"]).default("rating").describe("Best rated, fastest or cheapest first."),
  limit: z.number().int().min(1).max(30).default(10).describe("Most restaurants to return."),
});
export type SearchInput = z.output<typeof searchSchema>;

export const addToCartSchema = z.strictObject({
  dishId: z.string().min(1).max(100).describe("A dish id from a search or a menu, not a name."),
  quantity: z.number().int().min(0).max(MAX_QUANTITY).default(1),
  mode: z.enum(["add", "set"]).default("add")
    .describe("'add' puts this many more in the cart. 'set' makes it exactly this many; 'set' with 0 removes the dish."),
  replaceCart: z.boolean().default(false)
    .describe("Empty a cart from another restaurant first. Only after the user agreed to lose it."),
}).refine((input) => input.mode === "set" || input.quantity > 0, {
  path: ["quantity"], message: "Must be at least 1 when adding. To remove a dish, use mode 'set' with quantity 0.",
});
export const setQuantitySchema = z.strictObject({ quantity: z.number().int().min(0).max(MAX_QUANTITY) });

export const placeOrderSchema = z.strictObject({
  confirmationId: z.string().min(1).max(100).describe("The id from the latest order preview."),
  acknowledgeHighValue: z.boolean().default(false)
    .describe("Needed above ₹2,000. True only if the user, told the total, said yes a second time."),
});
