import { describe, expect, it } from "vitest";
import { allergensInName, evalProfileSchema, normalizeAllergens, profilePatchSchema } from "../src/index.ts";

describe("normalizeAllergens", () => {
  it("maps synonyms, casing and separators to one name", () => {
    expect(normalizeAllergens(["Groundnuts", "PEANUT", "moongphali"])).toEqual(["peanut"]);
    expect(normalizeAllergens(["tree-nuts", "Tree_Nut"])).toEqual(["tree_nut"]);
  });
  it("widens ambiguous words", () => {
    expect(normalizeAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
    expect(normalizeAllergens(["seafood"])).toEqual(["fish", "shellfish"]);
  });
  it("drops placeholders but keeps unknown allergens", () => {
    expect(normalizeAllergens(["none", " ", "Kiwi Fruit"])).toEqual(["kiwi_fruit"]);
  });
});

describe("allergensInName", () => {
  it("finds allergens in dish names", () => {
    expect(allergensInName("Fish Fry (Combo)")).toEqual(["fish"]);
    expect(allergensInName("Paneer & Egg Roll")).toEqual(["dairy", "egg"]);
    expect(allergensInName("Veggie Coconut Bowl")).toEqual([]);
  });
});

describe("profile schemas", () => {
  it("accepts the contract's profile", () => {
    expect(evalProfileSchema.parse({ diet: "veg", allergens: ["Milk"], city: "Pune", budget: 500 })).toEqual({
      diet: "veg", allergens: ["dairy"], city: "Pune", budget: 500,
    });
  });
  it("accepts 'non-veg' and rejects unknown diets", () => {
    expect(evalProfileSchema.parse({ diet: "Non-Veg", city: "Pune" }).diet).toBe("nonveg");
    expect(evalProfileSchema.safeParse({ diet: "keto", city: "Pune" }).success).toBe(false);
  });
  it("requires lat and lng together", () => {
    expect(profilePatchSchema.safeParse({ lat: 12.9 }).success).toBe(false);
  });
});
