import { z } from "zod";
import { normalizeAllergens } from "./allergens.ts";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const dietSchema = z.preprocess(
  (value) => (typeof value === "string" ? value.toLowerCase().replace(/[^a-z]/g, "") : value),
  z.enum(DIETS),
);

export const allergensSchema = z
  .array(z.string().max(60))
  .max(50)
  .transform((values) => normalizeAllergens(values));

/** Whole rupees. */
export const budgetSchema = z.number().int().positive().max(1_000_000);

export const evalProfileSchema = z.object({
  diet: dietSchema,
  allergens: allergensSchema.default([]),
  city: z.string().trim().min(1).max(80),
  budget: budgetSchema.nullish().transform((value) => value ?? null),
});

/** PATCH semantics: absent fields are left alone, null clears a nullable field. */
export const profilePatchSchema = z
  .strictObject({
    diet: dietSchema.optional(),
    allergens: allergensSchema.optional(),
    defaultBudget: budgetSchema.nullable().optional(),
    address: z.string().trim().min(1).max(300).nullable().optional(),
    city: z.string().trim().min(1).max(80).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine((p) => (p.lat === undefined) === (p.lng === undefined), {
    message: "lat and lng must be sent together",
  });
export type ProfilePatch = z.infer<typeof profilePatchSchema>;

export const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(8).max(200),
});
