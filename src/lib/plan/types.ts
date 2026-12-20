/**
 * The meal deck's view model: what the deck UI receives and calls back with.
 * The import and database side (Phase 1) produce these; the deck component
 * (Phase 2) only ever sees these shapes, so the two can be built apart.
 */

export const PLAN_PERIODS = ["breakfast", "lunch", "snack", "dinner", "dessert"] as const;
export type PlanPeriod = (typeof PLAN_PERIODS)[number];

export const PERIOD_LABEL: Record<PlanPeriod, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  snack: "Snack",
  dinner: "Dinner",
  dessert: "Dessert",
};

/** Per serving. Shown in this order: calories, protein, fat, fiber. Carbs are kept but not on the card. */
export type PlanMacros = {
  calories: number;
  proteinG: number;
  fatG: number;
  fiberG: number;
  carbsG: number | null;
};

export type MealStatus = "queued" | "done" | "skipped" | "swapped";

/** Something a card can be swapped for. */
export type SwapOption = {
  /** Stable key to pass back to onSwap. */
  key: string;
  /** "alternate": Claude's other version of this meal. "week": another unused meal this week, same period. "rotation": a saved favourite. */
  source: "alternate" | "week" | "rotation";
  title: string;
  macros: PlanMacros;
  minutes: number | null;
  imageUrl: string | null;
};

export type DeckMeal = {
  id: number;
  /** Claude's id for it, e.g. "mon-dinner". */
  planKey: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  period: PlanPeriod;
  title: string;
  servings: number;
  minutes: number | null;
  macros: PlanMacros;
  /** Title of the meal this is leftovers of, if any: "Leftover beef skillet". */
  leftoverOf: string | null;
  imageUrl: string | null;
  status: MealStatus;
  /** Recipe to open in cook mode. */
  recipeId: number;
  swapOptions: SwapOption[];
};

export type DayProgress = {
  date: string;
  eaten: PlanMacros;
  targets: Partial<Pick<PlanMacros, "calories" | "proteinG" | "fatG" | "fiberG">>;
};

/** Everything the deck screen renders. Meals come in eating order. */
export type DeckData = {
  weekOf: string;
  meals: DeckMeal[];
  today: DayProgress;
};

/** What the deck can ask for. Each returns once the change is saved. */
export type DeckActions = {
  done(mealId: number): Promise<void>;
  skip(mealId: number): Promise<void>;
  swap(mealId: number, optionKey: string): Promise<void>;
  /** Reverts the most recent done/skip/swap. */
  undo(mealId: number): Promise<void>;
};
