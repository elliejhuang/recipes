/**
 * The meal deck's database side: importing a week, reading the deck, and the
 * four things a card can do. Server-only; the actions in ./actions.ts wrap it.
 */
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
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
  planInputs,
  planWeeks,
  recipes,
  type PlanMealRow,
} from "@/db/schema";
import { parseIngredientLine, shortenAmount, splitAmount } from "@/lib/parse-ingredient";
import { withUniqueNames, type DraftSlot } from "@/lib/slots";
import type { MealPeriod } from "@/lib/meal-periods";
import type { PlanDish, PlanWeek } from "./format";
import { advanceInputs, mergeInputs, nextMonday, type PlanInputs } from "./inputs";
import { dedupeSwaps } from "@/components/deck/format";
import type { CookedMeal, DeckData, DeckIngredient, DeckMeal, PlanMacros, PlanPeriod, SwapOption } from "./types";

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

type Query = typeof db | Tx;

/** The stored profile and the week it describes, or nothing yet. */
async function loadProfile(q: Query) {
  const [row] = await q.select().from(planInputs).where(eq(planInputs.id, 1));
  return row ?? null;
}

async function storeProfile(q: Query, data: PlanInputs, asOf: string) {
  await q
    .insert(planInputs)
    .values({ id: 1, data, asOf })
    .onConflictDoUpdate({ target: planInputs.id, set: { data, asOf, updatedAt: new Date() } });
}

/**
 * The inputs for the week being planned (default: the coming Monday), carried
 * forward from the last time they were saved, so the cycle week and season
 * have already moved on. First time through, targets come from the newest plan.
 */
export async function getPlanInputs(target = nextMonday()) {
  if (process.env.OFFLINE_DB === "1") return { week_of: target, inputs: {} as PlanInputs, as_of: null, weeks_advanced: 0 };
  const row = await loadProfile(db);
  let base: PlanInputs = row?.data ?? {};
  if (!row) {
    const week = await getCurrentWeek();
    if (week) base = { targets: week.targets, ...(week.inputs ?? {}) };
  }
  const { inputs, weeks } = advanceInputs(base, row?.asOf ?? null, target);
  return { week_of: target, inputs, as_of: row?.asOf ?? null, weeks_advanced: weeks };
}

/** Saves edits to the inputs for the week being planned; whatever isn't in `patch` stays. */
export async function savePlanInputs(patch: PlanInputs, target = nextMonday()) {
  const current = await getPlanInputs(target);
  const inputs = mergeInputs(current.inputs, patch);
  await storeProfile(db, inputs, target);
  return { ...current, inputs, as_of: target, weeks_advanced: 0 };
}

/** Saves a parsed week. Everything goes in one transaction: a half-imported week is worse than none. */
export async function importWeek(week: PlanWeek, raw: string): Promise<number> {
  const rotation = await rotationRecipeIds();

  return db.transaction(async (tx) => {
    // The plan's own "inputs" (and its targets) update the profile, and the
    // result is kept on the week as what it was planned from.
    const profile = await loadProfile(tx);
    const carried = advanceInputs(profile?.data ?? {}, profile?.asOf ?? null, week.week_of).inputs;
    const inputs = mergeInputs(carried, { ...week.inputs, targets: { ...week.inputs?.targets, ...week.targets } });
    await storeProfile(tx, inputs, week.week_of);

    let groceryListId: number | null = null;
    if (week.groceries.length) {
      // A new week's list replaces the old one: drop every list an earlier
      // import made. Lists she made herself are never linked, so they stay.
      const old = await tx
        .select({ id: planWeeks.groceryListId })
        .from(planWeeks)
        .where(isNotNull(planWeeks.groceryListId));
      const oldIds = old.map((o) => o.id).filter((id): id is number => id !== null);
      if (oldIds.length) await tx.delete(groceryLists).where(inArray(groceryLists.id, oldIds));

      const [list] = await tx
        .insert(groceryLists)
        .values({ name: `Week of ${week.week_of}`, isAuto: false, position: -1 })
        .returning({ id: groceryLists.id });
      groceryListId = list.id;
      await tx.insert(groceryItems).values(
        week.groceries.map((g, position) => ({
          listId: list.id,
          name: g.amount ? `${g.item}, ${g.amount}` : g.item,
          position,
          detail: g.aisle,
          isManual: true,
        })),
      );
    }

    const [w] = await tx
      .insert(planWeeks)
      .values({ weekOf: week.week_of, targets: week.targets, notes: week.notes ?? null, raw, inputs, groceryListId })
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

/** The newest week as the deck sees it, or null if nothing has been imported. */
export async function getDeckData(): Promise<DeckData | null> {
  const week = await getCurrentWeek();
  if (!week) return null;

  const rows = await db
    .select({ meal: planMeals, imageUrl: recipes.imageUrl })
    .from(planMeals)
    .innerJoin(recipes, eq(planMeals.recipeId, recipes.id))
    .where(eq(planMeals.weekId, week.id))
    .orderBy(asc(planMeals.date), asc(planMeals.position), asc(planMeals.id));

  const byKey = new Map(rows.map((r) => [r.meal.planKey, r.meal]));
  const rotation = await db
    .select({ id: recipes.id, title: recipes.title, imageUrl: recipes.imageUrl, calories: recipes.calories, proteinG: recipes.proteinG, fatG: recipes.fatG, fiberG: recipes.fiberG, carbsG: recipes.carbsG, cookMinutes: recipes.cookMinutes, mealPeriods: recipes.mealPeriods })
    .from(listMembers)
    .innerJoin(lists, eq(listMembers.listId, lists.id))
    .innerJoin(recipes, eq(listMembers.recipeId, recipes.id))
    .where(eq(lists.name, ROTATION_LIST));

  const rotationIds = new Set(rotation.map((r) => r.id));
  const queued = rows.filter((r) => r.meal.status === "queued");

  const recipeIds = [...new Set(queued.map((r) => r.meal.recipeId))];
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

  const meals: DeckMeal[] = queued.map(({ meal, imageUrl }) => {
    const period = meal.period as PlanPeriod;
    const swapOptions: SwapOption[] = dedupeSwaps([
      ...rows
        .filter((r) => r.meal.status === "alternate" && r.meal.alternateOf === (meal.alternateOf ?? meal.id))
        .filter((r) => r.meal.id !== meal.id)
        .map((r): SwapOption => ({ key: `alt:${r.meal.id}`, source: "alternate", title: r.meal.title, macros: macrosOf(r.meal), minutes: r.meal.minutes, imageUrl: r.imageUrl })),
      ...rows
        .filter((r) => r.meal.period === period && (r.meal.status === "skipped" || r.meal.status === "swapped") && r.meal.recipeId !== meal.recipeId)
        .map((r): SwapOption => ({ key: `week:${r.meal.id}`, source: "week", title: r.meal.title, macros: macrosOf(r.meal), minutes: r.meal.minutes, imageUrl: r.imageUrl })),
      ...rotation
        .filter((r) => r.mealPeriods.includes(RECIPE_PERIOD[period]) && r.id !== meal.recipeId)
        .map((r): SwapOption => ({ key: `rot:${r.id}`, source: "rotation", title: r.title, macros: macrosOf(r), minutes: r.cookMinutes, imageUrl: r.imageUrl })),
    ], meal.title);
    return {
      id: meal.id,
      planKey: meal.planKey,
      date: meal.date,
      period,
      title: meal.title,
      servings: meal.servings,
      minutes: meal.minutes,
      macros: macrosOf(meal),
      leftoverOf: meal.leftoverOfKey ? byKey.get(meal.leftoverOfKey)?.title ?? null : null,
      imageUrl,
      status: "queued",
      recipeId: meal.recipeId,
      inRotation: rotationIds.has(meal.recipeId),
      swapOptions,
      ingredients: ingByRecipe.get(meal.recipeId) ?? [],
    };
  });

  const day = meals[0]?.date ?? rows.at(-1)?.meal.date ?? week.weekOf;
  const eaten = rows
    .filter((r) => r.meal.date === day && r.meal.status === "done")
    .reduce(
      (sum, r) => {
        const m = macrosOf(r.meal);
        return { calories: sum.calories + m.calories, proteinG: sum.proteinG + m.proteinG, fatG: sum.fatG + m.fatG, fiberG: sum.fiberG + m.fiberG, carbsG: (sum.carbsG ?? 0) + (m.carbsG ?? 0) };
      },
      { calories: 0, proteinG: 0, fatG: 0, fiberG: 0, carbsG: 0 } as PlanMacros,
    );

  return {
    weekOf: week.weekOf,
    meals,
    today: {
      date: day,
      eaten,
      targets: { calories: week.targets.calories, proteinG: week.targets.protein_g, fatG: week.targets.fat_g, fiberG: week.targets.fiber_g },
    },
  };
}

/* ------------------------------------------------------------ read back --- */

/**
 * A saved week as plain data (the MCP get_week_plan tool): the newest week, or
 * the newest import for `weekOf`. Unlike the deck it includes every meal,
 * whatever its status, with the recipe's ingredients and steps.
 */
export async function getWeekPlan(weekOf?: string) {
  const [week] = await db
    .select()
    .from(planWeeks)
    .where(weekOf ? eq(planWeeks.weekOf, weekOf) : undefined)
    .orderBy(desc(planWeeks.id))
    .limit(1);
  if (!week) return null;

  const rows = await db
    .select({ meal: planMeals, method: recipes.method })
    .from(planMeals)
    .innerJoin(recipes, eq(planMeals.recipeId, recipes.id))
    .where(eq(planMeals.weekId, week.id))
    .orderBy(asc(planMeals.date), asc(planMeals.position), asc(planMeals.id));

  const recipeIds = [...new Set(rows.map((r) => r.meal.recipeId))];
  const ingRows = recipeIds.length
    ? await db
        .select({ recipeId: ingredients.recipeId, raw: ingredients.raw })
        .from(ingredients)
        .where(and(inArray(ingredients.recipeId, recipeIds), eq(ingredients.selected, true)))
        .orderBy(asc(ingredients.position), asc(ingredients.id))
    : [];
  const ingByRecipe = new Map<number, string[]>();
  for (const r of ingRows) ingByRecipe.set(r.recipeId, [...(ingByRecipe.get(r.recipeId) ?? []), r.raw]);

  const keyById = new Map(rows.map((r) => [r.meal.id, r.meal.planKey]));
  const groceries = week.groceryListId
    ? await db
        .select({ name: groceryItems.name, aisle: groceryItems.detail })
        .from(groceryItems)
        .where(eq(groceryItems.listId, week.groceryListId))
        .orderBy(asc(groceryItems.position), asc(groceryItems.id))
    : [];

  return {
    id: week.id,
    week_of: week.weekOf,
    targets: week.targets,
    notes: week.notes,
    inputs: week.inputs,
    saved_at: week.createdAt.toISOString(),
    meals: rows.map(({ meal, method }) => ({
      id: meal.planKey,
      date: meal.date,
      period: meal.period,
      title: meal.title,
      servings: meal.servings,
      minutes: meal.minutes,
      status: meal.status,
      leftover_of: meal.leftoverOfKey,
      alternate_of: meal.alternateOf ? keyById.get(meal.alternateOf) ?? null : null,
      macros: {
        calories: meal.calories,
        protein_g: meal.proteinG,
        carbs_g: meal.carbsG,
        fat_g: meal.fatG,
        fiber_g: meal.fiberG,
      },
      ingredients: ingByRecipe.get(meal.recipeId) ?? [],
      steps: method ? method.split("\n") : [],
      rating: meal.rating,
      note: meal.note,
    })),
    groceries,
  };
}

/* --------------------------------------------------------------- actions --- */

async function getMeal(id: number) {
  const [meal] = await db.select().from(planMeals).where(eq(planMeals.id, id));
  if (!meal) throw new Error("That meal isn't in the plan anymore.");
  return meal;
}

export async function markDone(id: number) {
  const meal = await getMeal(id);
  if (meal.status !== "queued") return;
  await db.transaction(async (tx) => {
    await tx.update(planMeals).set({ status: "done", actedAt: new Date() }).where(eq(planMeals.id, id));
    await tx.insert(cooks).values({ recipeId: meal.recipeId });
  });
}

export async function markSkipped(id: number) {
  await db
    .update(planMeals)
    .set({ status: "skipped", actedAt: new Date() })
    .where(and(eq(planMeals.id, id), eq(planMeals.status, "queued")));
}

/**
 * Puts something else in this card's place. Keys: "alt:<plan meal id>" (one
 * of Claude's alternates), "week:<plan meal id>" (a meal skipped or swapped out
 * earlier this week), "rot:<recipe id>" (a Rotation recipe).
 */
export async function swapMeal(id: number, optionKey: string) {
  const meal = await getMeal(id);
  if (meal.status !== "queued") return;
  const [kind, raw] = optionKey.split(":");
  const ref = Number(raw);
  if (!Number.isInteger(ref)) throw new Error(`Unknown swap option "${optionKey}".`);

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

/** Reverses the last done/skip/swap on this card. */
export async function undoMeal(id: number) {
  const meal = await getMeal(id);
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
        .set({ status: "queued", actedAt: null, swappedTo: null })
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
  const rotation = await getRotationRecipeIds();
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
    inRotation: rotation.has(meal.recipeId),
    photoUrl: photo?.url ?? null,
  };
}

/** Writes. Rating is 1 to 5; the note is trimmed, empty means none. */
export async function rateMealRow(mealId: number, rating: number, note: string) {
  const r = Math.round(rating);
  if (!Number.isInteger(r) || r < 1 || r > 5) throw new Error("Rating is 1 to 5.");
  await db
    .update(planMeals)
    .set({ rating: r, note: note.trim() || null })
    .where(eq(planMeals.id, mealId));
}

/** Writes. Adds the meal's recipe to the Rotation list (made if it doesn't exist yet). */
export async function saveMealToWheel(mealId: number) {
  const meal = await getMeal(mealId);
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
