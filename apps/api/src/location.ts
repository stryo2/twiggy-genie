import { type Db, restaurants } from "@twiggy/db";
import { avg, sql } from "drizzle-orm";
import { AppError } from "./errors.ts";

const ALIASES: Record<string, string> = {
  bangalore: "bengaluru", bengaluru: "bangalore", bombay: "mumbai", mumbai: "bombay",
  gurgaon: "gurugram", gurugram: "gurgaon", "new delhi": "delhi", delhi: "new delhi",
  madras: "chennai", chennai: "madras", calcutta: "kolkata", kolkata: "calcutta",
};

/** Finds a served city by name. Its centre is the mean location of its restaurants. */
export async function resolveCity(db: Db, name: string) {
  const cities = await db
    .select({
      city: restaurants.city,
      lat: avg(restaurants.lat).mapWith(Number),
      lng: avg(restaurants.lng).mapWith(Number),
    })
    .from(restaurants)
    .groupBy(restaurants.city)
    .orderBy(sql`${restaurants.city}`);
  const wanted = name.trim().toLowerCase();
  const match =
    cities.find((c) => c.city.toLowerCase() === wanted) ??
    cities.find((c) => c.city.toLowerCase() === ALIASES[wanted]);
  if (!match) {
    throw new AppError("unknown_city", `Twiggy does not deliver there. Cities: ${cities.map((c) => c.city).join(", ")}.`);
  }
  return match;
}
