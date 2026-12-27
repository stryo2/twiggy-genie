export type Meal = "breakfast" | "lunch" | "evening snacks" | "dinner" | "a late-night bite";

/** What people usually eat at this hour in India, wherever the server runs. */
export function mealAt(now: Date): Meal {
  const hour = Number(now.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })) % 24;
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "evening snacks";
  if (hour >= 19 && hour < 23) return "dinner";
  return "a late-night bite";
}
