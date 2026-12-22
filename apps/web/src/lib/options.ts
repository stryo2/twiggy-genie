/** Cities Twiggy delivers in: those with restaurants in the dataset. */
export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

export const DIETS = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-vegetarian" },
] as const;

export const dietLabel = (diet: string | null) => DIETS.find((d) => d.value === diet)?.label ?? "No diet set";
export const allergenLabel = (name: string) => name.replace("_", " ");
