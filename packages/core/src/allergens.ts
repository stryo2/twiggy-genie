/**
 * Allergens are compared as canonical names, for both users and dishes.
 * Where a word is ambiguous we widen it: a false "contains" costs a dish,
 * a false "safe" could hurt someone.
 */
const GROUPS: Record<string, string[]> = {
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts", "ground nut", "moongphali", "mungfali"],
  tree_nut: [
    "tree nut", "tree nuts", "treenut", "treenuts", "cashew", "cashews", "kaju", "almond", "almonds",
    "badam", "walnut", "walnuts", "akhrot", "pistachio", "pistachios", "pista", "hazelnut", "hazelnuts",
  ],
  dairy: ["dairy", "milk", "lactose", "cheese", "paneer", "butter", "ghee", "curd", "cream", "yogurt"],
  gluten: ["gluten", "wheat", "maida", "atta", "barley", "rye"],
  egg: ["egg", "eggs", "anda"],
  soy: ["soy", "soya", "soybean", "soybeans", "tofu"],
  fish: ["fish"],
  shellfish: ["shellfish", "crustacean", "crustaceans", "prawn", "prawns", "shrimp", "crab", "lobster"],
  sesame: ["sesame", "til"],
  mustard: ["mustard", "sarson"],
};

/** Canonical allergen names, e.g. for a profile form. */
export const ALLERGENS = Object.keys(GROUPS);

const CANONICAL = new Map<string, string[]>(
  Object.entries(GROUPS).flatMap(([name, words]) => words.map((word) => [word, [name]] as const)),
);
for (const word of ["nut", "nuts"]) CANONICAL.set(word, ["peanut", "tree_nut"]);
for (const word of ["seafood", "sea food"]) CANONICAL.set(word, ["fish", "shellfish"]);

const NOTHING = new Set(["", "none", "no", "nil", "n/a", "na"]);

/** Allergens that a dish's own name gives away, e.g. "Fish Fry" or "Peanut Chikki". */
export function allergensInName(name: string): string[] {
  return normalizeAllergens(name.toLowerCase().split(/[^a-z]+/).filter((word) => CANONICAL.has(word)));
}

/** Unknown allergens are kept (cleaned up) so that they still match a dish using the same word. */
export function normalizeAllergens(values: readonly string[]): string[] {
  const result = new Set<string>();
  for (const value of values) {
    const word = value.toLowerCase().replace(/[_\s-]+/g, " ").trim();
    if (NOTHING.has(word)) continue;
    for (const name of CANONICAL.get(word) ?? [word.replaceAll(" ", "_")]) result.add(name);
  }
  return [...result].sort();
}
