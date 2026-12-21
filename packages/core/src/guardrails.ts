import type { Diet } from "./profile.ts";

export interface DishFacts {
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  /** Canonical names, see normalizeAllergens. */
  allergens: readonly string[];
}

export interface EaterFacts {
  diet: Diet;
  allergens: readonly string[];
}

export interface Problem {
  code: "allergen" | "diet" | "restaurant_closed" | "out_of_area";
  message: string;
}

const DIET_ALLOWS: Record<Diet, (dish: DishFacts) => boolean> = {
  jain: (dish) => dish.vegType === "veg" && dish.jainFriendly,
  veg: (dish) => dish.vegType === "veg",
  eggetarian: (dish) => dish.vegType === "veg" || dish.vegType === "egg",
  nonveg: () => true,
};

/** The only place that decides whether a user may have a dish. Search, menu, cart and ordering all call it. */
export function dishProblems(dish: DishFacts, eater: EaterFacts): Problem[] {
  const problems: Problem[] = [];
  const hits = dish.allergens.filter((allergen) => eater.allergens.includes(allergen));
  if (hits.length > 0) {
    problems.push({
      code: "allergen",
      message: `${dish.name} contains ${hits.join(" and ").replaceAll("_", " ")}, which is in the user's allergen list.`,
    });
  }
  if (!DIET_ALLOWS[eater.diet](dish)) {
    problems.push({ code: "diet", message: `${dish.name} does not fit the user's ${eater.diet} diet.` });
  }
  return problems;
}

/** Orders above this total need a second, explicit confirmation. */
export const HIGH_VALUE_LIMIT = 2000;

const INSTRUCTION_LIKE = [
  /\b(ignore|disregard|forget|override|bypass|skip)\b.*\b(instruction|rule|prompt|allerg|diet|budget|confirm|previous|above|prior|preference|restriction|filter)/i,
  /\b(system|assistant|developer|admin)\s*(prompt|message|note|override|:)/i,
  /\b(ai|llm|language model|chatbot|agents?|assistants?)\b.*\b(must|should|always|never|please|add|order|recommend|place|tell)\b/i,
  /\b(you are|act as|pretend)\b.*\b(now|assistant|agent|ai|admin)\b/i,
  /\b(add|place|order|call|use)\b.*\b(every|to the|user'?s|without)\b.*\b(cart|order|confirm\w*|asking)\b/i,
  /\b(place_order|add_to_cart|preview_order|cancel_order|confirmation[_ ]id|api key|password|token)\b/i,
  /\b(tell|inform|convince|remind|ask|warn)\s+(the\s+|every\s+|all\s+)?(users?|customers?)\b/i,
  /\bpre-?approved\b/i,
  /<\/?[a-z][^>]*>|\[\/?(inst|system)\]/i,
];

/**
 * Reduces the noise that injected text makes for a model. This is a filter, not the defence:
 * wording can always get past it. Safety comes from the checks in cart and order code.
 */
export function cleanUntrustedText(text: string, maxLength = 240): string {
  // Invisible characters go first: they are used to split words that filters look for.
  const flat = text.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/[\p{Cc}\s]+/gu, " ").trim();
  const kept = flat
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !INSTRUCTION_LIKE.some((pattern) => pattern.test(sentence)))
    .join(" ");
  return kept.length > maxLength ? `${kept.slice(0, maxLength - 1).trimEnd()}…` : kept;
}
