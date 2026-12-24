"use client";

import { type Diet, dishProblems } from "@twiggy/core";
import { useEffect, useRef, useState } from "react";
import { allergenLabel, dietLabel } from "@/lib/options";
import { Tiffin, type VegType } from "./tiffin";

/** A few dishes from the dataset, chosen so that every diet and the common allergies change the stack. */
const SAMPLES: { name: string; vegType: VegType; jainFriendly: boolean; allergens: string[] }[] = [
  { name: "Idli Sambar", vegType: "veg", jainFriendly: true, allergens: [] },
  { name: "Lemon Rice", vegType: "veg", jainFriendly: true, allergens: ["peanut"] },
  { name: "Mysore Masala Dosa", vegType: "veg", jainFriendly: false, allergens: [] },
  { name: "Egg Biryani", vegType: "egg", jainFriendly: false, allergens: ["egg"] },
  { name: "Rava Upma", vegType: "veg", jainFriendly: true, allergens: ["gluten", "tree_nut"] },
  { name: "Chettinad Chicken", vegType: "nonveg", jainFriendly: false, allergens: [] },
  { name: "Chilli Paneer", vegType: "veg", jainFriendly: false, allergens: ["dairy", "soy"] },
];

interface Eater { diet: Diet; allergens: string[] }

/**
 * The page around the sign-in and profile forms. The tiffin follows the diet and allergies
 * picked in the form, using the same rule function as the server.
 */
export function Stage({ title, initial, children }: { title: string; initial: Eater; children: React.ReactNode }) {
  const [eater, setEater] = useState(initial);
  const formsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = formsRef.current;
    if (!root) return;
    const read = (event: Event) => {
      const form = event.target instanceof HTMLFormElement ? event.target : (event.target as HTMLInputElement).form;
      if (!form?.elements.namedItem("diet")) return;
      // A reset event fires before the fields change.
      setTimeout(() => {
        const data = new FormData(form);
        setEater({ diet: (data.get("diet") as Diet | null) ?? "nonveg", allergens: data.getAll("allergens").map(String) });
      });
    };
    root.addEventListener("change", read);
    root.addEventListener("reset", read);
    return () => {
      root.removeEventListener("change", read);
      root.removeEventListener("reset", read);
    };
  }, []);

  const dishes = SAMPLES.map((dish) => ({ dish, problem: dishProblems(dish, eater)[0] }));
  const leftOut = dishes.filter((d) => d.problem).map(({ dish, problem }) => {
    const reason = problem?.code === "allergen"
      ? dish.allergens.filter((a) => eater.allergens.includes(a)).map(allergenLabel).join(", ")
      : `not ${dietLabel(eater.diet).toLowerCase().replace("jain", "Jain")}`;
    return `${dish.name} (${reason})`;
  });

  return (
    <main className="stage">
      <section className="stage-show">
        <span className="wordmark">Twiggy</span>
        <h1>{title}</h1>
        <div className="stage-tiffin">
          <Tiffin
            label="Sample dishes that fit this profile"
            tiers={dishes.map(({ dish, problem }) => ({ id: dish.name, name: dish.name, vegType: dish.vegType, out: !!problem }))}
          />
        </div>
        <p className="stage-note" aria-live="polite">
          {leftOut.length > 0 ? `Left out: ${leftOut.join(", ")}.` : "Everything fits. Pick a diet or an allergy to see dishes leave."}
        </p>
      </section>
      <div className="stage-forms" ref={formsRef}>{children}</div>
    </main>
  );
}
