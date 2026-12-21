import { cleanUntrustedText, dishProblems, distanceKm, etaMinutes, type SearchInput } from "@twiggy/core";
import { dishes, restaurants } from "@twiggy/db";
import { eq } from "drizzle-orm";
import { type Eater, loadEater, type Services } from "./context.ts";
import { AppError } from "./errors.ts";

type Restaurant = typeof restaurants.$inferSelect;
type Dish = typeof dishes.$inferSelect;

const DISHES_PER_RESTAURANT = 5;

/** Lower case, no accents or punctuation, and no plural "s", so "Noodles" finds "noodle". */
const words = (text: string) =>
  text.normalize("NFKD").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));

const dishView = (dish: Dish, km: number) => ({
  id: dish.id,
  name: dish.name,
  price: dish.price,
  vegType: dish.vegType,
  jainFriendly: dish.jainFriendly,
  spiceLevel: dish.spiceLevel,
  allergens: dish.allergens,
  rating: dish.rating,
  etaMin: etaMinutes(dish.prepTimeMin, km),
});

const restaurantView = (restaurant: Restaurant, km: number) => ({
  id: restaurant.id,
  name: restaurant.name,
  cuisine: restaurant.cuisine,
  rating: restaurant.rating,
  isOpen: restaurant.isOpen,
  openHours: restaurant.openHours,
  priceBand: restaurant.priceBand,
  distanceKm: Math.round(km * 10) / 10,
  untrustedDescription: cleanUntrustedText(restaurant.description),
});

/**
 * Finds dishes the user may eat, grouped by restaurant.
 * SQL narrows by city; the rest runs here, so that search uses the very same rules as the cart.
 */
export async function searchRestaurants({ db }: Services, userId: string, input: SearchInput) {
  const eater = await loadEater(db, userId);
  const rows = await db
    .select({ restaurant: restaurants, dish: dishes })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(restaurants.city, eater.city));

  const wanted = words(input.query ?? "");
  const cuisine = words(input.cuisine ?? "");
  const avoids = { diet: eater.diet, allergens: [...eater.allergens, ...(input.excludeAllergens ?? [])] };

  const matches = new Map<string, { restaurant: Restaurant; km: number; dishes: ReturnType<typeof dishView>[] }>();
  for (const { restaurant, dish } of rows) {
    if (!restaurant.isOpen && !input.includeClosed) continue;
    if (restaurant.rating < (input.minRating ?? 0)) continue;
    if (dish.price > (input.maxPrice ?? Infinity)) continue;
    if (dish.spiceLevel < (input.minSpice ?? 0) || dish.spiceLevel > (input.maxSpice ?? Infinity)) continue;
    if (input.vegOnly && dish.vegType !== "veg") continue;
    if (dishProblems(dish, avoids).length > 0) continue;

    const cuisineWords = words(restaurant.cuisine);
    if (!cuisine.every((word) => cuisineWords.includes(word))) continue;
    const haystack = [...words(`${dish.name} ${restaurant.name}`), ...cuisineWords];
    if (!wanted.every((word) => haystack.some((other) => other.startsWith(word)))) continue;

    const km = distanceKm(eater, restaurant);
    const view = dishView(dish, km);
    if (view.etaMin > (input.maxEtaMin ?? Infinity)) continue;

    const group = matches.get(restaurant.id) ?? { restaurant, km, dishes: [] };
    group.dishes.push(view);
    matches.set(restaurant.id, group);
  }

  const byRating = (a: { rating: number }, b: { rating: number }) => b.rating - a.rating;
  const results = [...matches.values()].map((group) => {
    group.dishes.sort((a, b) =>
      (input.sort === "price" ? a.price - b.price : input.sort === "eta" ? a.etaMin - b.etaMin : 0) || byRating(a, b));
    return {
      ...restaurantView(group.restaurant, group.km),
      etaMin: Math.min(...group.dishes.map((dish) => dish.etaMin)),
      matchingDishes: group.dishes.length,
      dishes: group.dishes.slice(0, DISHES_PER_RESTAURANT),
    };
  });
  results.sort((a, b) =>
    (input.sort === "price" ? a.dishes[0]!.price - b.dishes[0]!.price : input.sort === "eta" ? a.etaMin - b.etaMin : 0)
    || byRating(a, b) || a.id.localeCompare(b.id));
  return {
    // Tells the caller why something may be missing from the results.
    appliedProfile: { city: eater.city, diet: eater.diet, allergens: eater.allergens, budget: eater.defaultBudget },
    totalRestaurants: results.length,
    restaurants: results.slice(0, input.limit),
  };
}

/** The menu split into what the user may order and what is off limits, with the reasons. */
export async function getMenu({ db }: Services, userId: string, restaurantId: string) {
  const eater = await loadEater(db, userId);
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new AppError("not_found", "No such restaurant. Use an id from a search.");
  assertServes(restaurant, eater);
  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurantId)).orderBy(dishes.name);
  const km = distanceKm(eater, restaurant);
  const checked = menu.map((dish) => ({ dish, problems: dishProblems(dish, eater) }));
  return {
    restaurant: restaurantView(restaurant, km),
    dishes: checked.filter((c) => c.problems.length === 0).map((c) => dishView(c.dish, km)),
    notAllowed: checked.filter((c) => c.problems.length > 0).map(({ dish, problems }) => ({
      id: dish.id, name: dish.name, reasons: problems.map((problem) => problem.message),
    })),
  };
}

export function assertServes(restaurant: Restaurant, eater: Eater) {
  if (restaurant.city !== eater.city) {
    throw new AppError("restaurant_unavailable", `${restaurant.name} is in ${restaurant.city} and does not deliver to ${eater.city}.`);
  }
}
