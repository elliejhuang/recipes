/**
 * Cook mode's reads (server only). Read-only: nothing here writes.
 * The one write cook mode makes, ticking groceries, lives in ./actions.ts.
 */
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { groceryItems, ingredients, planMeals, planWeeks, recipes } from "@/db/schema";
import { getWeekListId } from "@/lib/plan/server";
import type { PlanPeriod } from "@/lib/plan/types";
import { groupSlots } from "@/lib/slots";
import type { CookData } from "./types";

export const stepsOf = (method: string | null) =>
  (method ?? "")
    .split(/\n+/)
    // "1." or "Step 1:" alone on its line is a marker for the next line, not a step.
    .map((l) => l.replace(/^\s*(?:step\s*)?\d+\s*(?:[.)](?=\s|[a-z]|$)|:(?!\d)|[\-–—](?=\s|$))\s*/i, "").trim())
    .filter(Boolean);

export async function getCookData(mealId: number): Promise<CookData | null> {
  if (!Number.isInteger(mealId) || process.env.OFFLINE_DB === "1") return null;
  const [meal] = await db.select().from(planMeals).where(eq(planMeals.id, mealId));
  if (!meal) return null;

  const [[recipe], rows, [week], sameDay] = await Promise.all([
    db.select().from(recipes).where(eq(recipes.id, meal.recipeId)),
    db.select().from(ingredients).where(eq(ingredients.recipeId, meal.recipeId)).orderBy(asc(ingredients.position)),
    db.select().from(planWeeks).where(eq(planWeeks.id, meal.weekId)),
    db
      .select()
      .from(planMeals)
      .where(and(eq(planMeals.weekId, meal.weekId), eq(planMeals.date, meal.date), eq(planMeals.status, "done"))),
  ]);
  if (!recipe) return null;

  // A week that came without groceries keeps using the list before it, the same one the Groceries tab shows.
  const listId = week?.groceryListId ?? (await getWeekListId());
  const groceries = listId
    ? await db
        .select({ id: groceryItems.id, name: groceryItems.name, checked: groceryItems.checked })
        .from(groceryItems)
        .where(eq(groceryItems.listId, listId))
        .orderBy(asc(groceryItems.position), asc(groceryItems.id))
    : [];

  const eaten = sameDay.reduce(
    (sum, m) => ({
      calories: sum.calories + (m.calories ?? 0),
      proteinG: sum.proteinG + (m.proteinG ?? 0),
      fatG: sum.fatG + (m.fatG ?? 0),
      fiberG: sum.fiberG + (m.fiberG ?? 0),
      carbsG: (sum.carbsG ?? 0) + (m.carbsG ?? 0),
    }),
    { calories: 0, proteinG: 0, fatG: 0, fiberG: 0, carbsG: 0 as number | null },
  );
  const t = week?.targets ?? {};

  return {
    mealId: meal.id,
    title: meal.title,
    period: meal.period as PlanPeriod,
    recipeServings: recipe.servings,
    minutes: meal.minutes ?? recipe.cookMinutes,
    macros: {
      calories: meal.calories ?? recipe.calories ?? 0,
      proteinG: meal.proteinG ?? recipe.proteinG ?? 0,
      fatG: meal.fatG ?? recipe.fatG ?? 0,
      fiberG: meal.fiberG ?? recipe.fiberG ?? 0,
      carbsG: meal.carbsG ?? recipe.carbsG ?? null,
    },
    slots: groupSlots(rows).map((slot) => ({
      name: slot.name,
      options: slot.options.map((o) => ({ line: o.raw, selected: o.selected })),
    })),
    steps: stepsOf(recipe.method),
    groceries,
    today: { eaten, targets: { calories: t.calories, proteinG: t.protein_g, fatG: t.fat_g, fiberG: t.fiber_g } },
  };
}
