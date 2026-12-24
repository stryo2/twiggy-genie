/** Cities Twiggy delivers in: those with restaurants in the dataset. */
export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

export const DIETS = [
  { value: "veg", label: "Vegetarian", mark: "veg" },
  { value: "jain", label: "Jain", mark: "veg" },
  { value: "eggetarian", label: "Eggetarian", mark: "egg" },
  { value: "nonveg", label: "Non-vegetarian", mark: "nonveg" },
] as const;

export const dietLabel = (diet: string | null) => DIETS.find((d) => d.value === diet)?.label ?? "No diet set";
/** The food mark shown next to a diet. */
export const dietMark = (diet: string | null) => DIETS.find((d) => d.value === diet)?.mark ?? "veg";
export const allergenLabel = (name: string) => name.replace("_", " ");
