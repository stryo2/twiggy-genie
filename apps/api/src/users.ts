import { hash, verify } from "@node-rs/argon2";
import type { credentialsSchema, evalProfileSchema, ProfilePatch } from "@twiggy/core";
import { type Db, profiles, users } from "@twiggy/db";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { AppError } from "./errors.ts";
import { resolveCity } from "./location.ts";

type Credentials = z.infer<typeof credentialsSchema>;

export async function signUp(db: Db, { email, password }: Credentials) {
  const passwordHash = await hash(password);
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ email, passwordHash }).onConflictDoNothing().returning();
    if (!user) throw new AppError("email_taken", "An account with this email already exists.");
    await tx.insert(profiles).values({ userId: user.id });
    return user.id;
  });
}

// Checked when the email is unknown, so that login takes as long either way.
const decoyHash = hash("no account has this password");

export async function logIn(db: Db, { email, password }: Credentials) {
  const [user] = await db.select().from(users).where(eq(users.email, email));
  const matches = await verify(user?.passwordHash ?? (await decoyHash), password);
  if (!user?.passwordHash || !matches) throw new AppError("unauthorized", "Wrong email or password.");
  return user.id;
}

export async function createEvalUser(db: Db, profile: z.infer<typeof evalProfileSchema>) {
  const place = await resolveCity(db, profile.city);
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({}).returning();
    await tx.insert(profiles).values({
      userId: user!.id,
      diet: profile.diet,
      allergens: profile.allergens,
      defaultBudget: profile.budget,
      address: `${place.city} city centre`,
      ...place,
    });
    return user!.id;
  });
}

export async function getUser(db: Db, userId: string) {
  const [row] = await db
    .select({ id: users.id, email: users.email, profile: profiles })
    .from(users)
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .where(eq(users.id, userId));
  if (!row) return null;
  const { userId: _, ...profile } = row.profile;
  return { id: row.id, email: row.email, profile };
}
export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getUser>>>;

export async function updateProfile(db: Db, userId: string, patch: ProfilePatch) {
  const changes = { ...patch };
  if (patch.city !== undefined) {
    const place = await resolveCity(db, patch.city);
    changes.city = place.city;
    // Without exact coordinates the old ones would point at the previous city.
    if (patch.lat === undefined) Object.assign(changes, { lat: place.lat, lng: place.lng });
  }
  if (Object.values(changes).some((value) => value !== undefined)) {
    await db.update(profiles).set(changes).where(eq(profiles.userId, userId));
  }
  return getUser(db, userId);
}
