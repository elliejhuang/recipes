/**
 * The parts of the day Today deals cards for. Lunch and dinner share one pool
 * of recipes; they're still told apart by the clock so the heading reads right.
 * Snacks never take over the top of Today — they're always one tap down in the
 * rotation.
 */
export const MEAL_PERIODS = [
  { key: "breakfast", label: "Breakfast" },
  { key: "main", label: "Lunch & Dinner" },
  { key: "snack", label: "Snacks" },
] as const;

export type MealPeriod = (typeof MEAL_PERIODS)[number]["key"];

export function isMealPeriod(value: unknown): value is MealPeriod {
  return MEAL_PERIODS.some((p) => p.key === value);
}

export function mealLabel(period: string | null | undefined) {
  return MEAL_PERIODS.find((p) => p.key === period)?.label ?? null;
}

/** "Lunch · Dinner": one recipe's meals on a line. */
export function mealsLabel(periods: string[]) {
  return mealsList(periods).join(" · ");
}

/**
 * Same list, kept apart so a pill-per-period display can render each one. Feedback r6: a "main" dish reads as two
 * meals, "Lunch" and "Dinner", because that's how she picks them. They still share one pool underneath.
 */
export function mealsList(periods: string[]): string[] {
  return MEAL_PERIODS.filter((p) => periods.includes(p.key)).flatMap((p) =>
    p.key === "main" ? ["Lunch", "Dinner"] : p.key === "snack" ? ["Snack"] : [p.label],
  );
}

/** Feedback r5: the recipe sheet's tags, lowercase. */
export function mealTags(periods: string[]): string[] {
  return mealsList(periods).map((m) => m.toLowerCase());
}

/**
 * What the clock says you're eating next, in the viewer's own time zone:
 * breakfast until 11:30, lunch until 4, dinner after.
 */
export function periodNow(date = new Date()): {
  period: MealPeriod;
  heading: string;
} {
  const minutes = date.getHours() * 60 + date.getMinutes();
  if (minutes < 11 * 60 + 30) return { period: "breakfast", heading: "Breakfast" };
  if (minutes < 16 * 60) return { period: "main", heading: "Lunch" };
  return { period: "main", heading: "Dinner" };
}

/** "today", "yesterday", "5 days ago", "3 weeks ago". */
export function sinceLabel(date: Date | string | null, now = new Date()) {
  if (!date) return null;
  const then = new Date(date);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(then)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}
