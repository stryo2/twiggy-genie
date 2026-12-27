import { expect, it } from "vitest";
import { mealAt } from "../src/meals.ts";

it.each([
  ["04:59", "a late-night bite"], ["05:00", "breakfast"], ["10:59", "breakfast"], ["11:00", "lunch"], ["16:00", "evening snacks"],
  ["19:00", "dinner"], ["23:00", "a late-night bite"], ["00:30", "a late-night bite"],
])("at %s in India it is time for %s", (time, meal) => {
  expect(mealAt(new Date(`2026-12-27T${time}:00+05:30`))).toBe(meal);
});
