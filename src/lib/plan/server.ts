/**
 * The meal deck's database side: importing a week, reading the deck, and the
 * four things a card can do. Server-only; the actions in ./actions.ts wrap it.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  cooks,
  groceryItems,
  groceryLists,
  ingredients,
  listMembers,
  lists,
  planMeals,
  photos,
  planWeeks,
  recipes,
  type PlanMealRow,
} from "@/db/schema";
import { parseIngredientLine, shortenAmount, splitAmount } from "@/lib/parse-ingredient";
import { withUniqueNames, type DraftSlot } from "@/lib/slots";
import type { MealPeriod } from "@/lib/meal-periods";
import { type PlanDish, type PlanWeek } from "./format";
import { dedupeSwaps } from "@/components/deck/format";
import { stepsOf } from "@/lib/cook/server";
import { slotPosition, type CookedMeal, type DeckData, type DeckIngredient, type DeckMeal, type PlanMacros, type PlanPeriod, type SwapOption } from "./types";

export const ROTATION_LIST = "Rotation";

/* The recipe box has three meal tags; the plan has five periods. */
const RECIPE_PERIOD: Record<PlanPeriod, MealPeriod> = {
  breakfast: "breakfast",
  lunch: "main",
  dinner: "main",
  snack: "snack",
  dessert: "snack",
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A plan dish becomes an ordinary recipe; ingredient swaps become slot options. */
async function insertRecipe(tx: Tx, dish: PlanDish, period: PlanPeriod): Promise<number> {
  const [row] = await tx
    .insert(recipes)
    .values({
      title: dish.title.trim(),
      servings: Math.max(1, Math.round(dish.servings)),
      cookMinutes: dish.minutes ? Math.round(dish.minutes) : null,
      method: dish.steps.map((s) => s.trim()).filter(Boolean).join("\n") || null,
      tags: ["meal plan"],
      mealPeriods: [RECIPE_PERIOD[period]],
      calories: dish.macros.calories,
      proteinG: dish.macros.protein_g,
      carbsG: dish.macros.carbs_g ?? null,
      fatG: dish.macros.fat_g,
      fiberG: dish.macros.fiber_g ?? null,
      nutritionSource: "imported",
    })
    .returning({ id: recipes.id });

  const nameOf = (line: string) => parseIngredientLine(line).name || line;
  const slots: DraftSlot[] = dish.ingredients.map((ing) => ({
    name: nameOf(ing.item),
    options: [
      { line: ing.item, selected: true },
      ...ing.swaps.map((line) => ({ line, selected: false })),
    ],
  }));
  const rows = withUniqueNames(slots, nameOf).flatMap((slot) =>
    slot.options.map((option) => ({ slot: slot.name, ...option })),
  );
  if (rows.length) {
    await tx.insert(ingredients).values(
      rows.map(({ slot, line, selected }, position) => {
        const parsed = parseIngredientLine(line);
        return {
          recipeId: row.id,
          position,
          raw: parsed.raw,
          quantity: parsed.quantity,
          unit: parsed.unit,
          name: parsed.name,
          note: parsed.note,
          slot,
          selected,
        };
      }),
    );
  }
  return row.id;
}

/** "Black bean tacos " and "black bean tacos" are the same dish. */
const dishKey = (title: string) => title.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Whether a recipe, or another with its name, is on the wheel already. By name too, because every week Claude plans
 * makes new recipes, so the same dish comes back with a new id.
 */
export async function getOnWheel(): Promise<(recipeId: number) => boolean> {
  if (process.env.OFFLINE_DB === "1") return () => false;
  const [saved, all] = await Promise.all([
    getRotationRecipeIds(),
    db.select({ id: recipes.id, title: recipes.title, tags: recipes.tags, mealPeriods: recipes.mealPeriods }).from(recipes),
  ]);
  // The same rule as the Recipes page: a recipe from a plan shows only once it's saved.
  const shown = all.filter((r) => r.mealPeriods.length && (!r.tags.includes("meal plan") || saved.has(r.id)));
  const names = new Set(shown.map((r) => dishKey(r.title)));
  const titleOf = new Map(all.map((r) => [r.id, r.title]));
  return (recipeId: number) => saved.has(recipeId) || names.has(dishKey(titleOf.get(recipeId) ?? ""));
}

async function rotationRecipeIds(): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: recipes.id, title: recipes.title })
    .from(listMembers)
    .innerJoin(lists, eq(listMembers.listId, lists.id))
    .innerJoin(recipes, eq(listMembers.recipeId, recipes.id))
    .where(eq(lists.name, ROTATION_LIST));
  return new Map(rows.map((r) => [r.title.trim().toLowerCase(), r.id]));
}

function macroColumns(m: PlanDish["macros"]) {
  return {
    calories: m.calories,
    proteinG: m.protein_g,
    carbsG: m.carbs_g ?? null,
    fatG: m.fat_g,
    fiberG: m.fiber_g ?? null,
  };
}

const groceryName = (g: PlanWeek["groceries"][number]) => (g.amount ? `${g.item}, ${g.amount}` : g.item);

/** Saves a parsed week. Everything goes in one transaction: a half-imported week is worse than none. */
export async function importWeek(week: PlanWeek, raw: string): Promise<number> {
  // Ellie, Dec 26: a repeat "shouldn't count as a new thing". The same reply pasted twice is the plan she already has.
  const now = await getCurrentWeek();
  if (now?.raw === raw) return now.id;
  const rotation = await rotationRecipeIds();

  return db.transaction(async (tx) => {
    let groceryListId: number | null = null;
    if (week.groceries.length) {
      // A new week's list replaces the old one: drop every list an earlier
      // import made. Lists she made herself are never linked, so they stay.
      const old = await tx
        .select({ id: planWeeks.groceryListId })
        .from(planWeeks)
        .where(isNotNull(planWeeks.groceryListId));
      const oldIds = old.map((o) => o.id).filter((id): id is number => id !== null);
      // Feedback r8: what she typed in herself moves to the new list, unless she has ticked it off. It has no aisle.
      const own = oldIds.length
        ? await tx
            .select({ id: groceryItems.id })
            .from(groceryItems)
            .where(and(inArray(groceryItems.listId, oldIds), isNull(groceryItems.detail), eq(groceryItems.checked, false)))
            .orderBy(asc(groceryItems.position), asc(groceryItems.id))
        : [];

      const [list] = await tx
        .insert(groceryLists)
        .values({ name: `Week of ${week.week_of}`, isAuto: false, position: -1 })
        .returning({ id: groceryLists.id });
      groceryListId = list.id;
      for (const [i, item] of own.entries()) {
        await tx.update(groceryItems).set({ listId: list.id, position: week.groceries.length + i }).where(eq(groceryItems.id, item.id));
      }
      // Items go with their list, so hers had to move first.
      if (oldIds.length) await tx.delete(groceryLists).where(inArray(groceryLists.id, oldIds));
      await tx.insert(groceryItems).values(
        week.groceries.map((g, position) => ({
          listId: list.id,
          name: groceryName(g),
          position,
          // Never blank: no aisle is how her own items are told apart.
          detail: g.aisle.trim() || "Other",
          isManual: true,
        })),
      );
    }

    const [w] = await tx
      .insert(planWeeks)
      .values({ weekOf: week.week_of, targets: week.targets, notes: week.notes ?? null, raw, groceryListId })
      .returning({ id: planWeeks.id });

    const keys = new Set(week.meals.map((m) => m.id));
    const isLeftover = (m: PlanWeek["meals"][number]) => !!m.leftover_of && keys.has(m.leftover_of);
    const recipeByKey = new Map<string, number>();

    // Cooked meals first, then leftovers, so a leftover can reuse the recipe
    // of the night it was cooked. Positions keep Claude's order either way.
    for (const meal of [...week.meals.filter((m) => !isLeftover(m)), ...week.meals.filter(isLeftover)]) {
      {
        let recipeId: number;
        const cookedAs = meal.leftover_of ? recipeByKey.get(meal.leftover_of) : undefined;
        if (cookedAs !== undefined) recipeId = cookedAs;
        else if (meal.rotation && rotation.has(meal.title.trim().toLowerCase())) {
          recipeId = rotation.get(meal.title.trim().toLowerCase())!;
        } else recipeId = await insertRecipe(tx, meal, meal.period);
        recipeByKey.set(meal.id, recipeId);

        const position = week.meals.indexOf(meal);
        const [row] = await tx
          .insert(planMeals)
          .values({
            weekId: w.id,
            recipeId,
            planKey: meal.id,
            date: meal.date,
            period: meal.period,
            position,
            title: meal.title,
            servings: meal.servings,
            minutes: meal.minutes ? Math.round(meal.minutes) : null,
            leftoverOfKey: meal.leftover_of ?? null,
            ...macroColumns(meal.macros),
          })
          .returning({ id: planMeals.id });

        for (const [i, alt] of meal.alternates.entries()) {
          const altRecipe = await insertRecipe(tx, alt, meal.period);
          await tx.insert(planMeals).values({
            weekId: w.id,
            recipeId: altRecipe,
            planKey: `${meal.id}~alt${i + 1}`,
            date: meal.date,
            period: meal.period,
            position,
            title: alt.title,
            servings: alt.servings,
            minutes: alt.minutes ? Math.round(alt.minutes) : null,
            status: "alternate",
            alternateOf: row.id,
            ...macroColumns(alt.macros),
          });
        }
      }
    }
    return w.id;
  });
}

/* ------------------------------------------------------------------ deck --- */

function macrosOf(row: Pick<PlanMealRow, "calories" | "proteinG" | "fatG" | "fiberG" | "carbsG">): PlanMacros {
  return {
    calories: row.calories ?? 0,
    proteinG: row.proteinG ?? 0,
    fatG: row.fatG ?? 0,
    fiberG: row.fiberG ?? 0,
    carbsG: row.carbsG ?? null,
  };
}

export async function getCurrentWeek() {
  // `npm run dev:offline` has no database: no week, so home shows the wheel.
  if (process.env.OFFLINE_DB === "1") return null;
  const [week] = await db.select().from(planWeeks).orderBy(desc(planWeeks.id)).limit(1);
  return week ?? null;
}

/** What she'd cook now, by the same rule as Plan's voice button: the next meal from `today` on, else whatever is left. */
export async function nextMealId(today: string): Promise<number | null> {
  const week = await getCurrentWeek();
  if (!week) return null;
  const queue = await db
    .select({ id: planMeals.id, date: planMeals.date })
    .from(planMeals)
    .where(and(eq(planMeals.weekId, week.id), eq(planMeals.status, "queued")))
    .orderBy(asc(planMeals.date), asc(planMeals.position), asc(planMeals.id));
  return (queue.find((m) => m.date >= today) ?? queue[0])?.id ?? null;
}

/** The list Claude filled last. A week that came without groceries leaves the one before in use, as the import note says. */
export async function getWeekListId(): Promise<number | null> {
  if (process.env.OFFLINE_DB === "1") return null;
  const [week] = await db.select({ id: planWeeks.groceryListId }).from(planWeeks).where(isNotNull(planWeeks.groceryListId)).orderBy(desc(planWeeks.id)).limit(1);
  return week?.id ?? null;
}

/** Feedback r5: what the swap sheet says about a meal from this week that isn't waiting on a day. */
const WHEN: Record<string, string> = { skipped: "Skipped", swapped: "Swapped out", done: "Made already" };

/** The newest week as the deck sees it, or null if nothing has been imported. */
export async function getDeckData(): Promise<DeckData | null> {
  const week = await getCurrentWeek();
  if (!week) return null;

  const rows = await db
    .select({ meal: planMeals, title: recipes.title, imageUrl: recipes.imageUrl, method: recipes.method })
    .from(planMeals)
    .innerJoin(recipes, eq(planMeals.recipeId, recipes.id))
    .where(eq(planMeals.weekId, week.id))
    .orderBy(asc(planMeals.date), asc(planMeals.position), asc(planMeals.id));

  const byKey = new Map(rows.map((r) => [r.meal.planKey, r.meal]));
  const rotation = await db
    .select({ id: recipes.id, title: recipes.title, imageUrl: recipes.imageUrl, calories: recipes.calories, proteinG: recipes.proteinG, fatG: recipes.fatG, fiberG: recipes.fiberG, carbsG: recipes.carbsG, cookMinutes: recipes.cookMinutes, mealPeriods: recipes.mealPeriods, method: recipes.method })
    .from(listMembers)
    .innerJoin(lists, eq(listMembers.listId, lists.id))
    .innerJoin(recipes, eq(listMembers.recipeId, recipes.id))
    .where(eq(lists.name, ROTATION_LIST));

  const onWheel = await getOnWheel();
  const queued = rows.filter((r) => r.meal.status === "queued");
  const planned = new Set(queued.map((r) => dishKey(r.meal.title)));
  // Feedback r5: skipped meals she can still make. One already swapped into another slot (its copy's key ends
  // "~week<id>") is back in the plan, so it isn't listed twice.
  const skipped = rows.filter(
    (r) =>
      // A swapped-out copy says nothing new: the meal it was copied from is listed again.
      (r.meal.status === "skipped" || (r.meal.status === "swapped" && !/~week\d+$/.test(r.meal.planKey))) &&
      !rows.some((c) => c.meal.planKey.endsWith(`~week${r.meal.id}`) && c.meal.status !== "swapped"),
  );

  // Feedback r8: the log also lists what she made.
  const made = rows.filter((r) => r.meal.status === "done");
  // Ellie, Dec 25: "the meals that I made ... I just want to see all of them": every week before this one too, and since
  // Dec 26 what was skipped then. What was swapped out is left behind with its week.
  const earlier = await db
    .select({ meal: planMeals, imageUrl: recipes.imageUrl })
    .from(planMeals)
    .innerJoin(recipes, eq(planMeals.recipeId, recipes.id))
    .where(and(ne(planMeals.weekId, week.id), inArray(planMeals.status, ["done", "skipped"])))
    .orderBy(desc(planMeals.date), desc(planMeals.position), desc(planMeals.id));

  // Everything a card or a swap can show, not just the meals waiting.
  const recipeIds = [...new Set([...rows.map((r) => r.meal.recipeId), ...rotation.map((r) => r.id)])];
  // Her own uploads live in `photos`, not on the recipe: cover first, else an imported picture.
  const shots = recipeIds.length
    ? await db.select({ recipeId: photos.recipeId, url: photos.url }).from(photos).where(inArray(photos.recipeId, recipeIds)).orderBy(desc(photos.isCover), asc(photos.position))
    : [];
  const earlierIds = [...new Set(earlier.map((r) => r.meal.recipeId))].filter((id) => !recipeIds.includes(id));
  const earlierShots = earlierIds.length
    ? await db.select({ recipeId: photos.recipeId, url: photos.url }).from(photos).where(inArray(photos.recipeId, earlierIds)).orderBy(desc(photos.isCover), asc(photos.position))
    : [];
  const photoOf = new Map<number, string>();
  for (const s of [...shots, ...earlierShots]) if (!photoOf.has(s.recipeId)) photoOf.set(s.recipeId, s.url);
  // The same dish from another week is another recipe, so a photo of it counts here too.
  const bare = [...rows.map((r) => ({ id: r.meal.recipeId, title: r.title })), ...rotation].filter((r) => !photoOf.has(r.id));
  const namesakes = bare.length
    ? await db.select({ title: recipes.title, url: photos.url }).from(photos).innerJoin(recipes, eq(photos.recipeId, recipes.id)).orderBy(desc(photos.isCover), desc(photos.id))
    : [];
  const photoByName = new Map<string, string>();
  for (const s of namesakes) if (!photoByName.has(dishKey(s.title))) photoByName.set(dishKey(s.title), s.url);
  const optionPhoto = (recipeId: number, title: string, imageUrl: string | null) => photoOf.get(recipeId) ?? imageUrl ?? photoByName.get(dishKey(title)) ?? null;
  const stepsBy = new Map<number, string[]>();
  for (const r of rows) if (!stepsBy.has(r.meal.recipeId)) stepsBy.set(r.meal.recipeId, stepsOf(r.method));
  for (const r of rotation) if (!stepsBy.has(r.id)) stepsBy.set(r.id, stepsOf(r.method));
  const ingRows = recipeIds.length
    ? await db
        .select({ recipeId: ingredients.recipeId, raw: ingredients.raw, selected: ingredients.selected })
        .from(ingredients)
        .where(inArray(ingredients.recipeId, recipeIds))
        .orderBy(asc(ingredients.position), asc(ingredients.id))
    : [];
  const ingByRecipe = new Map<number, DeckIngredient[]>();
  for (const r of ingRows) {
    if (!r.selected) continue;
    const { amount, rest } = splitAmount(r.raw);
    const list = ingByRecipe.get(r.recipeId) ?? [];
    list.push({ amount: shortenAmount(amount), name: rest });
    ingByRecipe.set(r.recipeId, list);
  }

  const cookable = (recipeId: number, imageUrl: string | null) => ({
    imageUrl: photoOf.get(recipeId) ?? imageUrl,
    ingredients: ingByRecipe.get(recipeId) ?? [],
    steps: stepsBy.get(recipeId) ?? [],
  });

  const titleOf = new Map(rows.map((r) => [r.meal.id, r.meal.title]));
  const recipeTitle = new Map(rows.map((r) => [r.meal.recipeId, r.title]));
  const toDeck = ({ meal, imageUrl }: Pick<(typeof rows)[number], "meal" | "imageUrl">): DeckMeal => {
    const period = meal.period as PlanPeriod;
    const swapOptions: SwapOption[] = dedupeSwaps([
      ...rows
        .filter((r) => r.meal.status === "alternate" && r.meal.alternateOf === (meal.alternateOf ?? meal.id))
        .filter((r) => r.meal.id !== meal.id)
        .map((r): SwapOption => ({ key: `alt:${r.meal.id}`, source: "alternate", title: r.meal.title, macros: macrosOf(r.meal), minutes: r.meal.minutes, ...cookable(r.meal.recipeId, optionPhoto(r.meal.recipeId, r.title, r.imageUrl)) })),
      ...rows
        .filter((r) => r.meal.period === period && ["skipped", "swapped", "done"].includes(r.meal.status) && r.meal.recipeId !== meal.recipeId)
        .map((r): SwapOption => ({ key: `week:${r.meal.id}`, source: "week", title: r.meal.title, macros: macrosOf(r.meal), minutes: r.meal.minutes, ...cookable(r.meal.recipeId, optionPhoto(r.meal.recipeId, r.title, r.imageUrl)), when: WHEN[r.meal.status] })),
      ...rotation
        // Ellie, Dec 26: nothing that's already in the plan. One she can trade days with is offered as that instead.
        .filter((r) => r.mealPeriods.includes(RECIPE_PERIOD[period]) && r.id !== meal.recipeId && !planned.has(dishKey(r.title)))
        .map((r): SwapOption => ({ key: `rot:${r.id}`, source: "rotation", title: r.title, macros: macrosOf(r), minutes: r.cookMinutes, ...cookable(r.id, optionPhoto(r.id, r.title, r.imageUrl)) })),
    ], meal.title);
    return {
      id: meal.id,
      planKey: meal.planKey,
      date: meal.date,
      period,
      position: meal.position,
      title: meal.title,
      servings: meal.servings,
      minutes: meal.minutes,
      macros: macrosOf(meal),
      leftoverOf: meal.leftoverOfKey ? byKey.get(meal.leftoverOfKey)?.title ?? null : null,
      ...cookable(meal.recipeId, imageUrl),
      swapPhotoUrl: optionPhoto(meal.recipeId, recipeTitle.get(meal.recipeId) ?? meal.title, imageUrl),
      status: meal.status as DeckMeal["status"],
      recipeId: meal.recipeId,
      inRotation: onWheel(meal.recipeId),
      rating: meal.rating,
      note: meal.note,
      swappedTo: meal.swappedTo,
      swappedFor: titleOf.get(meal.swappedTo ?? -1) ?? null,
      swapOptions,
    };
  };
  const meals = queued.map(toDeck);

  // Totals for every day, not just one: which day is "today" is the device's call (see useToday).
  const eatenByDate: Record<string, PlanMacros> = {};
  for (const r of rows) {
    if (r.meal.status !== "done") continue;
    const m = macrosOf(r.meal);
    const sum = (eatenByDate[r.meal.date] ??= { calories: 0, proteinG: 0, fatG: 0, fiberG: 0, carbsG: 0 });
    sum.calories += m.calories;
    sum.proteinG += m.proteinG;
    sum.fatG += m.fatG;
    sum.fiberG += m.fiberG;
    sum.carbsG = (sum.carbsG ?? 0) + (m.carbsG ?? 0);
  }
  const now = new Date();
  const serverToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  return {
    weekOf: week.weekOf,
    meals,
    skipped: skipped.map(toDeck),
    made: made.map(toDeck),
    // A list to look back on, so no swap options, ingredients or steps: the recipe sheet loads its own.
    earlier: earlier.map(({ meal, imageUrl }) => ({
      id: meal.id,
      planKey: meal.planKey,
      date: meal.date,
      period: meal.period as PlanPeriod,
      position: meal.position,
      title: meal.title,
      servings: meal.servings,
      minutes: meal.minutes,
      macros: macrosOf(meal),
      leftoverOf: null,
      imageUrl: photoOf.get(meal.recipeId) ?? imageUrl,
      status: meal.status as DeckMeal["status"],
      recipeId: meal.recipeId,
      inRotation: onWheel(meal.recipeId),
      rating: meal.rating,
      note: meal.note,
      swapOptions: [],
      ingredients: [],
      steps: [],
    })),
    today: {
      date: serverToday,
      eatenByDate,
      targets: { calories: week.targets.calories, proteinG: week.targets.protein_g, fatG: week.targets.fat_g, fiberG: week.targets.fiber_g },
    },
  };
}

/* --------------------------------------------------------------- actions --- */

async function getMeal(id: number) {
  const [meal] = await db.select().from(planMeals).where(eq(planMeals.id, id));
  if (!meal) throw new Error("That meal isn't in the plan anymore.");
  return meal;
}

/**
 * The meal now in this card's place. The deck keeps a card's id after a swap
 * until the page refreshes, and Next runs actions one at a time, so "Made it"
 * tapped right after a swap arrives naming the swapped-out row.
 */
async function current(id: number) {
  let meal = await getMeal(id);
  for (let hop = 0; hop < 10 && meal.status === "swapped" && meal.swappedTo; hop++) {
    meal = await getMeal(meal.swappedTo);
  }
  return meal;
}

export async function markDone(id: number) {
  const meal = await current(id);
  if (meal.status !== "queued") return;
  await db.transaction(async (tx) => {
    // The status check is in the update itself, so two quick taps can't log two cooks.
    const done = await tx
      .update(planMeals)
      .set({ status: "done", actedAt: new Date() })
      .where(and(eq(planMeals.id, meal.id), eq(planMeals.status, "queued")))
      .returning({ id: planMeals.id });
    if (done.length) await tx.insert(cooks).values({ recipeId: meal.recipeId });
  });
}

export async function markSkipped(id: number) {
  const meal = await current(id);
  await db
    .update(planMeals)
    .set({ status: "skipped", actedAt: new Date(), swappedTo: null })
    .where(and(eq(planMeals.id, meal.id), eq(planMeals.status, "queued")));
}

/**
 * Puts something else in this card's place. Keys: "alt:<plan meal id>" (one
 * of Claude's alternates), "week:<plan meal id>" (a meal skipped or swapped out
 * earlier this week), "rot:<recipe id>" (a Rotation recipe), "trade:<plan meal id>"
 * (feedback r5: another meal still to come; the two exchange days).
 * Feedback r8: the grocery list stays as it is. By the time she swaps, she has shopped.
 */
export async function swapMeal(id: number, optionKey: string): Promise<void> {
  const meal = await current(id);
  if (meal.status !== "queued") return;
  id = meal.id;
  const [kind, raw] = optionKey.split(":");
  const ref = Number(raw);
  if (!Number.isInteger(ref)) throw new Error(`Unknown swap option "${optionKey}".`);

  if (kind === "trade") {
    const other = await current(ref);
    if (other.status !== "queued" || other.id === meal.id) return;
    if (other.weekId !== meal.weekId || other.period !== meal.period) throw new Error("Those two can't trade places.");
    await db.transaction(async (tx) => {
      await tx.update(planMeals).set({ date: other.date, position: other.position }).where(eq(planMeals.id, meal.id));
      await tx.update(planMeals).set({ date: meal.date, position: meal.position }).where(eq(planMeals.id, other.id));
    });
    return;
  }

  await db.transaction(async (tx) => {
    let replacementId: number;
    const slot = { date: meal.date, period: meal.period, position: meal.position, weekId: meal.weekId };

    if (kind === "alt") {
      // The alternate takes this card's place; the original becomes one of its alternates.
      await tx.update(planMeals).set({ status: "queued", ...slot }).where(eq(planMeals.id, ref));
      replacementId = ref;
    } else if (kind === "week") {
      const [source] = await tx.select().from(planMeals).where(eq(planMeals.id, ref));
      if (!source) throw new Error("That meal isn't in the plan anymore.");
      const [row] = await tx
        .insert(planMeals)
        .values({
          ...slot,
          recipeId: source.recipeId,
          leftoverOfKey: source.leftoverOfKey,
          planKey: `${meal.planKey}~week${ref}`,
          title: source.title,
          servings: source.servings,
          minutes: source.minutes,
          calories: source.calories,
          proteinG: source.proteinG,
          carbsG: source.carbsG,
          fatG: source.fatG,
          fiberG: source.fiberG,
        })
        .returning({ id: planMeals.id });
      replacementId = row.id;
    } else if (kind === "rot") {
      const [recipe] = await tx.select().from(recipes).where(eq(recipes.id, ref));
      if (!recipe) throw new Error("That recipe is gone.");
      const [row] = await tx
        .insert(planMeals)
        .values({
          ...slot,
          recipeId: recipe.id,
          planKey: `${meal.planKey}~rot${ref}`,
          title: recipe.title,
          servings: 1,
          minutes: recipe.cookMinutes,
          calories: recipe.calories,
          proteinG: recipe.proteinG,
          carbsG: recipe.carbsG,
          fatG: recipe.fatG,
          fiberG: recipe.fiberG,
        })
        .returning({ id: planMeals.id });
      replacementId = row.id;
    } else {
      throw new Error(`Unknown swap option "${optionKey}".`);
    }

    await tx
      .update(planMeals)
      .set({ status: "swapped", swappedTo: replacementId, actedAt: new Date() })
      .where(eq(planMeals.id, id));
  });
}

/**
 * Feedback r5: a skipped or swapped-out meal goes back in the plan on `date`. What it was swapped for stays where it is,
 * and `swappedTo` is kept so putBackMeal knows which of the two it was.
 */
export async function restoreMeal(id: number, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("That isn't a date.");
  const meal = await getMeal(id);
  if (meal.status !== "skipped" && meal.status !== "swapped") return;
  const onDay = await db
    .select({ period: planMeals.period, position: planMeals.position })
    .from(planMeals)
    .where(and(eq(planMeals.weekId, meal.weekId), eq(planMeals.date, date), eq(planMeals.status, "queued")))
    .orderBy(asc(planMeals.position), asc(planMeals.id));
  await db
    .update(planMeals)
    .set({ status: "queued", actedAt: null, date, position: slotPosition(onDay, meal.period as PlanPeriod, meal.position) })
    .where(and(eq(planMeals.id, id), eq(planMeals.status, meal.status)));
}

/** Undoes restoreMeal: skipped or swapped out again, in its old place. */
export async function putBackMeal(id: number, place: { date: string; position: number }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(place.date) || !Number.isInteger(place.position)) throw new Error("That isn't a place in the plan.");
  const meal = await getMeal(id);
  await db
    .update(planMeals)
    .set({ status: meal.swappedTo ? "swapped" : "skipped", actedAt: new Date(), date: place.date, position: place.position })
    .where(and(eq(planMeals.id, id), eq(planMeals.status, "queued")));
}

const COPY = "~again";

/** Ellie, Dec 26: any meal in History can be made again. The old one keeps its day and rating; a copy joins this week's plan on `date`. */
export async function addMealAgain(id: number, date: string): Promise<number> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("That isn't a date.");
  const [meal, week] = [await getMeal(id), await getCurrentWeek()];
  if (!week) throw new Error("There's no week to add it to.");
  const onDay = await db
    .select({ period: planMeals.period, position: planMeals.position })
    .from(planMeals)
    .where(and(eq(planMeals.weekId, week.id), eq(planMeals.date, date), eq(planMeals.status, "queued")))
    .orderBy(asc(planMeals.position), asc(planMeals.id));
  const { recipeId, period, title, servings, minutes, calories, proteinG, carbsG, fatG, fiberG } = meal;
  const [row] = await db
    .insert(planMeals)
    .values({
      weekId: week.id,
      planKey: `${meal.planKey}${COPY}${id}`,
      date,
      position: slotPosition(onDay, period as PlanPeriod, meal.position),
      ...{ recipeId, period, title, servings, minutes, calories, proteinG, carbsG, fatG, fiberG },
    })
    .returning({ id: planMeals.id });
  return row.id;
}

/** Undoes addMealAgain, while the copy is still waiting to be made. */
export async function removeMealCopy(id: number) {
  await db.delete(planMeals).where(and(eq(planMeals.id, id), eq(planMeals.status, "queued"), like(planMeals.planKey, `%${COPY}%`)));
}

/** Reverses the last done/skip/swap on this card. */
export async function undoMeal(id: number): Promise<void> {
  let meal = await getMeal(id);
  // Swapped, then the swapped-in meal was marked: the last thing done on this
  // card is that mark, so undo it and leave the swap. Resetting the original
  // instead would put two meals in one slot.
  const tail = await current(id);
  if (tail.id !== meal.id && tail.status !== "queued") {
    meal = tail;
    id = tail.id;
  }
  // Swapped twice before the page refreshed: the last thing done is the last swap, not the first.
  while (meal.status === "swapped" && meal.swappedTo && meal.swappedTo !== tail.id) {
    meal = await getMeal(meal.swappedTo);
    id = meal.id;
  }
  let place: { date: string; position: number } | null = null;
  await db.transaction(async (tx) => {
    if (meal.status === "done") {
      // Remove the cook this card logged: the newest one for the recipe.
      const [cook] = await tx
        .select({ id: cooks.id })
        .from(cooks)
        .where(eq(cooks.recipeId, meal.recipeId))
        .orderBy(desc(cooks.cookedAt))
        .limit(1);
      if (cook) await tx.delete(cooks).where(eq(cooks.id, cook.id));
    }
    if (meal.status === "swapped" && meal.swappedTo) {
      const [replacement] = await tx.select().from(planMeals).where(eq(planMeals.id, meal.swappedTo));
      if (replacement?.status === "queued") {
        // It may have traded days since the swap, so the meal goes back where its stand-in is now.
        place = { date: replacement.date, position: replacement.position };
        if (replacement.alternateOf !== null) {
          await tx.update(planMeals).set({ status: "alternate" }).where(eq(planMeals.id, replacement.id));
        } else {
          await tx.delete(planMeals).where(eq(planMeals.id, replacement.id));
        }
      }
    }
    if (meal.status !== "queued" && meal.status !== "alternate") {
      await tx
        .update(planMeals)
        .set({ status: "queued", actedAt: null, swappedTo: null, ...(place ?? {}) })
        .where(eq(planMeals.id, id));
    }
  });
}

/** Count of plan meals, for the import screen's "this replaces" note. */
export async function weekMealCount(weekId: number) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(planMeals)
    .where(and(eq(planMeals.weekId, weekId), inArray(planMeals.status, ["queued", "done", "skipped", "swapped"])));
  return row?.n ?? 0;
}

/* ---------------------------------------------------- cooked sheet + wheel --- */


/** Recipe ids in the Rotation list: the only `meal plan` recipes the wheel shows. */
export async function getRotationRecipeIds(): Promise<Set<number>> {
  if (process.env.OFFLINE_DB === "1") return new Set();
  const rows = await db
    .select({ id: listMembers.recipeId })
    .from(listMembers)
    .innerJoin(lists, eq(listMembers.listId, lists.id))
    .where(eq(lists.name, ROTATION_LIST));
  return new Set(rows.map((r) => r.id));
}

/** Read-only: what the cooked sheet needs for one plan meal, or null if it's gone. */
export async function getCookedMeal(mealId: number): Promise<CookedMeal | null> {
  if (process.env.OFFLINE_DB === "1") return null;
  const [meal] = await db.select().from(planMeals).where(eq(planMeals.id, mealId));
  if (!meal) return null;
  const onWheel = await getOnWheel();
  const [photo] = await db
    .select({ url: photos.url })
    .from(photos)
    .where(eq(photos.recipeId, meal.recipeId))
    .orderBy(desc(photos.isCover), asc(photos.position))
    .limit(1);
  return {
    mealId: meal.id,
    recipeId: meal.recipeId,
    title: meal.title,
    rating: meal.rating,
    note: meal.note,
    inRotation: onWheel(meal.recipeId),
    photoUrl: photo?.url ?? null,
  };
}

/** Writes. Rating is 1 to 5, or null for none; the note is trimmed, empty means none. */
export async function rateMealRow(mealId: number, rating: number | null, note: string) {
  const r = rating === null ? null : Math.round(rating);
  if (r !== null && (!Number.isInteger(r) || r < 1 || r > 5)) throw new Error("Rating is 1 to 5.");
  await db
    .update(planMeals)
    .set({ rating: r, note: note.trim() || null })
    .where(eq(planMeals.id, mealId));
}

/** Writes. Adds the meal's recipe to the Rotation list (made if it doesn't exist yet), unless that dish is on the wheel already. */
export async function saveMealToWheel(mealId: number) {
  const meal = await getMeal(mealId);
  if ((await getOnWheel())(meal.recipeId)) return;
  await db.transaction(async (tx) => {
    let [list] = await tx.select({ id: lists.id }).from(lists).where(eq(lists.name, ROTATION_LIST));
    if (!list) {
      [list] = await tx.insert(lists).values({ name: ROTATION_LIST }).returning({ id: lists.id });
    }
    await tx.insert(listMembers).values({ listId: list.id, recipeId: meal.recipeId }).onConflictDoNothing();
  });
}

/** Where the Groceries button goes: this week's list if there is one, else the lists page. */
export async function getGroceriesHref(): Promise<string> {
  const week = await getCurrentWeek();
  return week?.groceryListId ? `/groceries?list=${week.groceryListId}` : "/groceries";
}
