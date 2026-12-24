import type { DayProgress, DeckData, DeckMeal, PlanMacros, PlanPeriod, SwapOption } from "./types";

/** A realistic week for the deck preview. Dates are relative to the day it's loaded. */
const iso = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const macros = (calories: number, proteinG: number, fatG: number, fiberG: number): PlanMacros => ({
  calories,
  proteinG,
  fatG,
  fiberG,
  carbsG: Math.max(0, Math.round((calories - proteinG * 4 - fatG * 9) / 4)),
});

const IMG_BOWL = "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=900&q=70";
const IMG_TOAST = "https://images.unsplash.com/photo-1482049016688-2d3e1b311543?w=900&q=70";

const POOL: Record<PlanPeriod, Omit<SwapOption, "key" | "source">[]> = {
  breakfast: [
    { title: "Greek yogurt, berries, walnuts", macros: macros(340, 26, 14, 5), minutes: 3, imageUrl: null },
    { title: "Veggie scramble on rye", macros: macros(410, 28, 20, 6), minutes: 12, imageUrl: IMG_TOAST },
    { title: "Overnight oats with chia", macros: macros(380, 20, 12, 10), minutes: 5, imageUrl: null },
  ],
  lunch: [
    { title: "Chicken, farro and cucumber salad", macros: macros(520, 41, 18, 9), minutes: 15, imageUrl: IMG_BOWL },
    { title: "Lentil soup with a soft egg", macros: macros(450, 30, 14, 14), minutes: 25, imageUrl: null },
    { title: "Tuna white bean tartine", macros: macros(430, 33, 15, 8), minutes: 10, imageUrl: null },
  ],
  snack: [
    { title: "Protein coffee and 2 dates", macros: macros(280, 22, 6, 3), minutes: 2, imageUrl: null },
    { title: "Cottage cheese and pear", macros: macros(210, 20, 4, 3), minutes: 2, imageUrl: null },
    { title: "Edamame with sea salt", macros: macros(190, 17, 8, 8), minutes: 6, imageUrl: null },
  ],
  dinner: [
    { title: "Chicken and broccoli", macros: macros(460, 37, 16, 7), minutes: 25, imageUrl: null },
    { title: "Miso salmon, greens, rice", macros: macros(560, 38, 24, 5), minutes: 22, imageUrl: null },
    { title: "Black bean and sweet potato tacos", macros: macros(530, 22, 15, 16), minutes: 30, imageUrl: null },
  ],
  dessert: [
    { title: "Dark chocolate and almonds", macros: macros(180, 4, 13, 3), minutes: 1, imageUrl: null },
    { title: "Baked cinnamon apple", macros: macros(150, 1, 3, 5), minutes: 20, imageUrl: null },
  ],
};

/** Swap options for a meal: `a` alternates, `w` from elsewhere in the week, `r` from the rotation. */
function swaps(id: number, period: PlanPeriod, title: string, a: number, w: number, r: number): SwapOption[] {
  const pool = POOL[period].filter((o) => o.title !== title);
  const out: SwapOption[] = [];
  let n = 0;
  const take = (count: number, source: SwapOption["source"]) => {
    for (let i = 0; i < count; i++) {
      const o = pool[(id + n) % pool.length];
      n++;
      out.push({ ...o, key: `${source}-${id}-${n}`, source });
    }
  };
  take(a, "alternate");
  take(w, "week");
  take(r, "rotation");
  return out;
}

type Seed = [
  day: number,
  period: PlanPeriod,
  title: string,
  cal: number,
  protein: number,
  fat: number,
  fiber: number,
  minutes: number | null,
  extra?: Partial<DeckMeal> & { swapCounts?: [number, number, number] },
];

const LONG =
  "Slow-roasted harissa chickpea and charred halloumi grain bowl with preserved lemon yoghurt, pickled shallots and toasted pomegranate seeds";

const SEEDS: Seed[] = [
  // Today: breakfast and lunch are eaten, the rest is still to come.
  [0, "breakfast", "Veggie scramble on rye", 410, 28, 20, 6, 12, { status: "done" }],
  [0, "lunch", "Chicken, farro and cucumber salad", 520, 41, 18, 9, 15, { status: "done" }],
  [0, "snack", "Protein coffee and 2 dates", 280, 22, 6, 3, 2, { swapCounts: [2, 2, 1] }],
  [0, "dinner", "Beef skillet with peppers and rice", 640, 44, 24, 6, 30, { imageUrl: IMG_BOWL, swapCounts: [2, 1, 2] }],
  [0, "dessert", "Dark chocolate and almonds", 180, 4, 13, 3, 1, { swapCounts: [1, 0, 1] }],
  [1, "breakfast", "Greek yogurt, berries, walnuts", 340, 26, 14, 5, 3, { imageUrl: IMG_TOAST }],
  [1, "lunch", "Beef skillet over greens", 470, 36, 17, 5, 8, { leftoverOf: "Beef skillet with peppers and rice" }],
  [1, "snack", "Cottage cheese and pear", 210, 20, 4, 3, 2],
  [1, "dinner", LONG, 690, 31, 28, 19, 55, { swapCounts: [2, 2, 2] }],
  [2, "breakfast", "Overnight oats with chia", 380, 20, 12, 10, 5],
  [2, "lunch", "Lentil soup with a soft egg", 450, 30, 14, 14, 25],
  [2, "snack", "Edamame with sea salt", 190, 17, 8, 8, 6],
  // No swap options at all: the sheet's empty state.
  [2, "dinner", "Mum’s braised short ribs", 720, 48, 38, 4, 180, { swapCounts: [0, 0, 0] }],
  [2, "dessert", "Baked cinnamon apple", 150, 1, 3, 5, 20],
  [3, "breakfast", "Veggie scramble on rye", 410, 28, 20, 6, 12],
  [3, "lunch", "Tuna white bean tartine", 430, 33, 15, 8, 10],
  [3, "snack", "Protein coffee and 2 dates", 280, 22, 6, 3, 2],
  [3, "dinner", "Miso salmon, greens, rice", 560, 38, 24, 5, 22],
  [4, "breakfast", "Greek yogurt, berries, walnuts", 340, 26, 14, 5, 3],
  [4, "lunch", "Chicken, farro and cucumber salad", 520, 41, 18, 9, 15],
  [4, "snack", "Cottage cheese and pear", 210, 20, 4, 3, 2],
  [4, "dinner", "Black bean and sweet potato tacos", 530, 22, 15, 16, 30],
  [5, "breakfast", "Overnight oats with chia", 380, 20, 12, 10, null],
  [5, "lunch", "Lentil soup with a soft egg", 450, 30, 14, 14, 25],
  [5, "dinner", "Chicken and broccoli", 460, 37, 16, 7, 25],
  [6, "breakfast", "Veggie scramble on rye", 410, 28, 20, 6, 12],
  [6, "lunch", "Tuna white bean tartine", 430, 33, 15, 8, 10],
  [6, "dinner", "Miso salmon, greens, rice", 560, 38, 24, 5, 22],
  [6, "dessert", "Baked cinnamon apple", 150, 1, 3, 5, 20],
];

const INGREDIENTS: DeckMeal["ingredients"][] = [
  [
    { amount: "200 g", name: "Chicken thighs, boneless" },
    { amount: "150 g", name: "Broccoli florets" },
    { amount: "1 tbsp", name: "Soy sauce" },
    { amount: "1", name: "Garlic clove, minced" },
    { amount: "1 tsp", name: "Sesame oil" },
  ],
  [
    { amount: "250 g", name: "Greek yogurt" },
    { amount: "80 g", name: "Mixed berries" },
    { amount: "20 g", name: "Walnuts, chopped" },
    { amount: "1 tsp", name: "Honey" },
  ],
  [
    { amount: "180 g", name: "Salmon fillet" },
    { amount: "120 g", name: "Cooked rice" },
    { amount: "100 g", name: "Spinach" },
    { amount: "1 tbsp", name: "White miso" },
  ],
];

const meals: DeckMeal[] = SEEDS.map(([day, period, title, cal, p, f, fi, minutes, extra], i) => {
  const id = i + 1;
  const counts = extra?.swapCounts ?? [1, 1, 1];
  const rest: Partial<DeckMeal> = { ...extra };
  delete (rest as { swapCounts?: unknown }).swapCounts;
  return {
    id,
    planKey: `${iso(day)}-${period}`,
    date: iso(day),
    period,
    position: i,
    title,
    servings: 1,
    minutes,
    macros: macros(cal, p, f, fi),
    leftoverOf: null,
    imageUrl: null,
    status: "queued",
    recipeId: 100 + id,
    swapOptions: swaps(id, period, title, counts[0], counts[1], counts[2]),
    ingredients: INGREDIENTS[(id + period.length) % INGREDIENTS.length],
    steps: ["Get everything out and chop what needs chopping.", "Cook the protein over medium-high heat, 5 to 6 minutes.", "Add the rest, toss together and taste for salt."],
    ...rest,
  };
});

const eaten = macros(0, 0, 0, 0);
for (const m of meals) {
  if (m.date !== iso(0) || m.status !== "done") continue;
  eaten.calories += m.macros.calories;
  eaten.proteinG += m.macros.proteinG;
  eaten.fatG += m.macros.fatG;
  eaten.fiberG += m.macros.fiberG;
}

const today: DayProgress = {
  date: iso(0),
  eatenByDate: { [iso(0)]: eaten },
  targets: { calories: 2100, proteinG: 140, fatG: 70, fiberG: 30 },
};

export const fixtureDeck: DeckData = { weekOf: iso(0), meals, today };
