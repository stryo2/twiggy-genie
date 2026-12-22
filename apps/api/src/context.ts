import type { Db } from "@twiggy/db";
import { profiles } from "@twiggy/db";
import { eq } from "drizzle-orm";
import { AppError } from "./errors.ts";

export interface Services {
  db: Db;
  now: () => Date;
  /** 1 is real time; 60 makes a simulated minute last one second. */
  simSpeed: number;
  onOrderPlaced?: () => void;
}

/**
 * Loads the profile fresh, and refuses to go on until diet and location are known.
 * Pass a transaction with `lock` so the profile can't change before that transaction ends.
 */
export async function loadEater(db: Db, userId: string, { lock = false } = {}) {
  const query = db.select().from(profiles).where(eq(profiles.userId, userId));
  const [profile] = lock ? await query.for("share") : await query;
  if (!profile) throw new AppError("not_found", "No such user.");
  const { diet, city, lat, lng } = profile;
  if (!diet || !city || lat === null || lng === null) {
    throw new AppError("profile_incomplete", "Set a diet and a city in the profile first.");
  }
  return { ...profile, diet, city, lat, lng };
}
export type Eater = Awaited<ReturnType<typeof loadEater>>;
