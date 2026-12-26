import type { CookData } from "./types";

/** A made-up dinner for /cook/preview and the intent tests. Nothing here touches the database. */
export const fixtureCook: CookData = {
  mealId: 0,
  title: "Lemon chicken with feta quinoa",
  period: "dinner",
  recipeServings: 2,
  minutes: 30,
  macros: { calories: 520, proteinG: 42, fatG: 22, fiberG: 6, carbsG: 38 },
  slots: [
    {
      name: "chicken thighs",
      options: [
        { line: "200 g chicken thighs", selected: true },
        { line: "200 g salmon fillet", selected: false },
        { line: "200 g firm tofu", selected: false },
      ],
    },
    {
      name: "quinoa",
      options: [
        { line: "1 cup cooked quinoa", selected: true },
        { line: "1 cup brown rice", selected: false },
      ],
    },
    { name: "eggs", options: [{ line: "2 eggs", selected: true }] },
    { name: "feta", options: [{ line: "1/4 cup crumbled feta", selected: true }] },
    { name: "baby spinach", options: [{ line: "2 cups baby spinach", selected: true }] },
    { name: "olive oil", options: [{ line: "1 tbsp olive oil", selected: true }] },
    { name: "garlic", options: [{ line: "2 cloves garlic", selected: true }] },
    { name: "salt", options: [{ line: "salt", selected: true }] },
  ],
  steps: [
    "Cook the quinoa according to the package, then fluff it with a fork and set it aside.",
    "Season the chicken with salt, garlic and a squeeze of lemon. Heat the olive oil in a pan over medium-high heat.",
    "Sear the chicken for 6 minutes per side until golden and cooked through, then rest it for 5 minutes.",
    "Wilt the spinach in the same pan for 1 minute, then stir in the quinoa and half the feta.",
    "Slice the chicken, serve it over the quinoa, and top with the rest of the feta.",
  ],
  groceries: [
    { id: 1, name: "Eggs, 1 dozen", checked: false },
    { id: 2, name: "Baby spinach, 5 oz", checked: false },
    { id: 3, name: "Feta, 6 oz", checked: false },
    { id: 4, name: "Chicken thighs, 1.5 lb", checked: true },
    { id: 5, name: "Quinoa, 1 bag", checked: false },
    { id: 6, name: "Lemons, 3", checked: false },
  ],
  today: {
    eaten: { calories: 930, proteinG: 69, fatG: 31, fiberG: 12, carbsG: 110 },
    targets: { calories: 2100, proteinG: 140, fatG: 70, fiberG: 30 },
  },
};
