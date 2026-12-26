/**
 * The meal deck's view model: what the deck UI receives and calls back with.
 * The import and database side (Phase 1) produce these; the deck component
 * (Phase 2) only ever sees these shapes, so the two can be built apart.
 */

import type { BeforeScale } from "@/lib/actions";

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

/** Card grounds: three pale tones from the palette, all for dark (#222) text. */
export const PERIOD_COLOR: Record<PlanPeriod, string> = {
  breakfast: "var(--color-blush)",
  lunch: "var(--color-blush)",
  snack: "var(--color-sage)",
  dinner: "var(--color-lilac)",
  dessert: "var(--color-sage)",
};

export type MealStatus = "queued" | "done" | "skipped" | "swapped";

/** Something a card can be swapped for. */
export type SwapOption = {
  /** Stable key to pass back to onSwap. */
  key: string;
  /** "alternate": Claude's other version of this meal. "week": another meal this week, same period. "rotation": a saved favourite. */
  source: "alternate" | "week" | "rotation";
  title: string;
  macros: PlanMacros;
  minutes: number | null;
  imageUrl: string | null;
  /** Feedback r5: which day a "week" option is on now, or "Skipped". */
  when?: string;
  /** Feedback r7: so a card just swapped in has its two tabs filled before the page refreshes. */
  ingredients?: DeckIngredient[];
  steps?: string[];
};

export type DeckMeal = {
  id: number;
  /** Claude's id for it, e.g. "mon-dinner". */
  planKey: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  period: PlanPeriod;
  /** Eating order within the week, as Claude listed it. */
  position: number;
  title: string;
  servings: number;
  minutes: number | null;
  macros: PlanMacros;
  /** Title of the meal this is leftovers of, if any: "Leftover beef skillet". */
  leftoverOf: string | null;
  imageUrl: string | null;
  /** For the swap sheet: the same, or a photo of the same dish from another week. */
  swapPhotoUrl?: string | null;
  status: MealStatus;
  /** Recipe to open in cook mode. */
  recipeId: number;
  /** True when the recipe is already in the Rotation list (the wheel). */
  inRotation?: boolean;
  /** What she thought of it, once made. */
  rating?: number | null;
  note?: string | null;
  /** For a meal swapped out: the plan meal that took its place, and that one's name. */
  swappedTo?: number | null;
  swappedFor?: string | null;
  swapOptions: SwapOption[];
  /** The recipe's ingredients with amounts as written. Empty when unknown (e.g. after a swap). */
  ingredients: DeckIngredient[];
  /** Feedback r5: how to make it, one line per step. Empty when unknown (e.g. right after a swap). */
  steps: string[];
};

export type DeckIngredient = { name: string; amount: string };

export type DayProgress = {
  /** The server's idea of today. The deck replaces it with the device's date once it's on screen. */
  date: string;
  /** What was marked done, by meal date, so any day's total is a lookup. */
  eatenByDate: Record<string, PlanMacros>;
  targets: Partial<Pick<PlanMacros, "calories" | "proteinG" | "fatG" | "fiberG">>;
};

/** Everything the deck screen renders. Meals come in eating order. */
export type DeckData = {
  weekOf: string;
  meals: DeckMeal[];
  /** Meals skipped or swapped out this week that aren't back in the plan, so they can still be made. */
  skipped?: DeckMeal[];
  /** Feedback r8: meals made this week, for the log. */
  made?: DeckMeal[];
  /** Meals made or skipped in the weeks before this one, newest first. */
  earlier?: DeckMeal[];
  today: DayProgress;
};

/**
 * Where a meal of `period` belongs among the meals already on a day: with its own kind, else right after the
 * last earlier one. Shared by the deck (at once) and the server (to save), so they agree.
 */
export function slotPosition(onDay: { period: string; position: number }[], period: PlanPeriod, fallback: number): number {
  const rank = (p: string) => (PLAN_PERIODS as readonly string[]).indexOf(p);
  const same = onDay.find((m) => m.period === period);
  if (same) return same.position;
  const before = onDay.filter((m) => rank(m.period) < rank(period)).map((m) => m.position);
  if (before.length) return Math.max(...before);
  return onDay.length ? Math.min(...onDay.map((m) => m.position)) : fallback;
}

/** Eating order: by day, then Claude's order, then the time of day. */
export function byEatingOrder(a: DeckMeal, b: DeckMeal): number {
  return a.date.localeCompare(b.date) || a.position - b.position || PLAN_PERIODS.indexOf(a.period) - PLAN_PERIODS.indexOf(b.period) || a.id - b.id;
}

/** What the deck can ask for. Each returns once the change is saved. */
export type DeckActions = {
  done(mealId: number): Promise<void>;
  skip(mealId: number): Promise<void>;
  /** "trade:<meal id>" exchanges two queued meals' days; doing it again puts them back. */
  swap(mealId: number, optionKey: string): Promise<void>;
  /** Feedback r5: puts a skipped or swapped-out meal back in the plan on `date`. */
  restore(mealId: number, date: string): Promise<void>;
  /** Ellie, Dec 26: "remake them". Adds a fresh copy of a meal to this week, on `date`, and hands back its id. */
  again?(mealId: number, date: string): Promise<number>;
  /** Takes that copy out again, unless it has been made or skipped since. */
  unagain?(copyId: number): Promise<void>;
  /** Undoes a restore: skipped or swapped out again, in its old place. */
  putBack(mealId: number, place: { date: string; position: number }): Promise<void>;
  /** Reverts the most recent done/skip/swap. */
  undo(mealId: number): Promise<void>;
  /** Half, double or four times a recipe's amounts. Hands back what undoes it, or null if the recipe is gone. */
  scale?(recipeId: number, factor: number): Promise<BeforeScale | null>;
  unscale?(recipeId: number, before: BeforeScale): Promise<void>;
};

/** What the cooked sheet shows and edits for one meal that was made. */
export type CookedMeal = {
  mealId: number;
  recipeId: number;
  title: string;
  rating: number | null;
  note: string | null;
  inRotation: boolean;
  photoUrl: string | null;
  /** The recipe's picture, for when she has no photo of her own. */
  imageUrl?: string | null;
};
