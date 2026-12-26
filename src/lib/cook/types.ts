import type { PlanMacros, PlanPeriod } from "@/lib/plan/types";

/** One saved ingredient slot and its options, as the recipe stores them. */
export type CookSlot = { name: string; options: { line: string; selected: boolean }[] };

export type GroceryRow = { id: number; name: string; checked: boolean };

export type DayTotals = {
  eaten: PlanMacros;
  targets: Partial<Pick<PlanMacros, "calories" | "proteinG" | "fatG" | "fiberG">>;
};

/** Everything the cook screen needs, read once on the server. */
export type CookData = {
  /** plan_meals id; 0 for the preview. */
  mealId: number;
  title: string;
  /** Colours the screen like the meal's card. */
  period: PlanPeriod;
  /** What the ingredient amounts are written for. */
  recipeServings: number;
  minutes: number | null;
  /** Per serving, as imported. */
  macros: PlanMacros;
  slots: CookSlot[];
  steps: string[];
  groceries: GroceryRow[];
  today: DayTotals | null;
};

/** Server calls the cook screen makes; the preview swaps in no-ops. */
export type CookActions = {
  checkGroceries(ids: number[], checked: boolean): Promise<void>;
  finish(mealId: number): Promise<void>;
};

/** An ingredient being cooked right now: what's on the counter may differ from the recipe. */
export type CookIngredient = {
  id: string;
  name: string;
  line: string;
  quantity: number | null;
  unit: string | null;
  /** Every line this slot could be (the current one included). */
  options: string[];
  /** The option line this ingredient currently is (so swaps never offer it). */
  base: string;
  original: { line: string; quantity: number | null; unit: string | null };
  /** The recipe's own words, never resized, so going back to its size is exact. */
  written?: { line: string; options: string[] };
  /** How many times the recipe's own size this is now. */
  size?: number;
};
