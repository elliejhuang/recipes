"use server";

import { isPlate, type PlateName } from "./plates";
import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import {
  cooks,
  groceryItems,
  groceryLists,
  ingredients,
  learnedIngredients,
  listMembers,
  lists,
  photos,
  planMeals,
  recipes,
  type Ingredient,
} from "@/db/schema";
import { aggregateGroceries } from "./aggregate-groceries";
import {
  estimateMacros,
  normalizeIngredientName,
  PORTION_UNIT,
  toLearnedEntry,
  type MacroOverride,
  EMPTY_MACROS,
} from "./nutrition";
import { isMealPeriod } from "./meal-periods";
import { afterTap, choiceSlots, nextPick } from "@/lib/slots";
import { groceryFromText, parseIngredientLine } from "./parse-ingredient";
import { perServingFactor, SCALES, scaleLine, scaleServings } from "./scale-line";
import {
  normalizeSlots,
  selectedLines,
  slotsFromLines,
  withUniqueNames,
  type DraftSlot,
} from "./slots";
import { ensureAutoList, getLearnedFoods, getPlanIngredients } from "./queries";

export type RecipeInput = {
  id?: number;
  title: string;
  imageUrl?: string | null;
  sourceUrl?: string | null;
  sourceName?: string | null;
  servings: number;
  prepMinutes?: number | null;
  cookMinutes?: number | null;
  tags?: string[];
  method?: string | null;
  notes?: string | null;
  /** Plain lines — each becomes its own one-option slot. Ignored when
   *  `slots` is given. */
  ingredientLines: string[];
  /** The ingredients and their swaps, from the editor. */
  slots?: DraftSlot[];
  nutrition?: {
    calories: number | null;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
    fiberG: number | null;
    sugarG: number | null;
    sodiumMg: number | null;
  } | null;
  nutritionSource?: string | null;
  /** Which meals Today offers it for. Left as they are when not given. */
  mealPeriods?: string[];
  /** The round crop of the cover photo. Left as it is when not given. */
  photoCrop?: PhotoCrop;
};

export type PhotoCrop = { x: number; y: number; zoom: number };

/**
 * Ingredient lines arrive as free text from every entry point — the manual
 * form, the import review screen, a paste. Parsing happens here so a recipe is
 * stored the same way no matter how it got in.
 */
const OVERRIDE_COLUMNS = [
  "caloriesOverride",
  "proteinOverride",
  "carbsOverride",
  "fatOverride",
  "fiberOverride",
  "sugarOverride",
] as const;

function clamp(value: number, min: number, max: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

/** Minutes as a whole number, or null for NaN, negatives and nonsense. */
function cleanMinutes(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  return Math.min(Math.round(value), 100_000);
}

/** One nutrition figure, or null when it isn't a sane non-negative number. */
function cleanMacro(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value < 0) return null;
  return Math.min(value, 1_000_000);
}

/** A slot named after what's in it, for lines that arrive without one. */
function defaultSlotName(line: string) {
  return parseIngredientLine(line).name || line;
}

function toSlots(input: Pick<RecipeInput, "slots" | "ingredientLines">): DraftSlot[] {
  return normalizeSlots(input.slots ?? slotsFromLines(input.ingredientLines, defaultSlotName));
}

async function writeIngredients(recipeId: number, slots: DraftSlot[]) {
  // Delete-then-insert has to be one step: if the insert fails, the recipe
  // must keep the ingredients it had rather than end up with none.
  await db.transaction(async (tx) => writeIngredientRows(tx, recipeId, slots));
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function writeIngredientRows(tx: Tx, recipeId: number, slots: DraftSlot[]) {
  // A hand-entered nutrition override lives on the ingredient row, but every
  // save deletes and reinserts every row for the recipe. Carry overrides
  // forward by matching on the raw line text — exact rewordings lose the
  // override, but an untouched line keeps it.
  const previous = await tx
    .select({
      raw: ingredients.raw,
      caloriesOverride: ingredients.caloriesOverride,
      proteinOverride: ingredients.proteinOverride,
      carbsOverride: ingredients.carbsOverride,
      fatOverride: ingredients.fatOverride,
      fiberOverride: ingredients.fiberOverride,
      sugarOverride: ingredients.sugarOverride,
    })
    .from(ingredients)
    .where(eq(ingredients.recipeId, recipeId));
  const overrideByRaw = new Map(
    previous
      .filter((p) => OVERRIDE_COLUMNS.some((col) => p[col] != null))
      .map((p) => [p.raw, p]),
  );

  await tx.delete(ingredients).where(eq(ingredients.recipeId, recipeId));

  const rows = withUniqueNames(slots, defaultSlotName)
    .flatMap((slot) => slot.options.map((option) => ({ slot: slot.name, ...option })))
    .map(({ slot, line, selected }, index) => {
      const parsed = parseIngredientLine(line);
      const carried = overrideByRaw.get(parsed.raw);
      return {
        recipeId,
        position: index,
        raw: parsed.raw,
        quantity: parsed.quantity,
        unit: parsed.unit,
        name: parsed.name,
        note: parsed.note,
        section: null,
        slot,
        selected,
        caloriesOverride: carried?.caloriesOverride ?? null,
        proteinOverride: carried?.proteinOverride ?? null,
        carbsOverride: carried?.carbsOverride ?? null,
        fatOverride: carried?.fatOverride ?? null,
        fiberOverride: carried?.fiberOverride ?? null,
        sugarOverride: carried?.sugarOverride ?? null,
      };
    });

  if (rows.length) await tx.insert(ingredients).values(rows);
}

export async function saveRecipe(input: RecipeInput): Promise<number> {
  // Today is the only way to browse recipes now, one meal at a time, so a
  // recipe with no meal would simply never show up anywhere. The editor
  // already stops you before this point; this is the backstop.
  if (!input.mealPeriods?.some(isMealPeriod)) {
    throw new Error("Pick at least one meal before saving.");
  }

  // When a recipe arrives with no nutrition at all, fall back to an estimate
  // from the ingredients, so a recipe never shows nothing while its ingredient
  // list says plenty.
  const slots = toSlots(input);
  let nutrition = input.nutrition
    ? {
        calories: cleanMacro(input.nutrition.calories),
        proteinG: cleanMacro(input.nutrition.proteinG),
        carbsG: cleanMacro(input.nutrition.carbsG),
        fatG: cleanMacro(input.nutrition.fatG),
        fiberG: cleanMacro(input.nutrition.fiberG),
        sugarG: cleanMacro(input.nutrition.sugarG),
        sodiumMg: cleanMacro(input.nutrition.sodiumMg),
      }
    : null;
  let nutritionSource = input.nutritionSource ?? null;

  const hasNutrition =
    nutrition !== null && Object.values(nutrition).some((v) => v !== null);

  // Re-estimate whenever the numbers came from an estimate in the first place,
  // not just when they're missing — otherwise editing the ingredients of a
  // recipe you typed in leaves the old estimate sitting there, quietly wrong.
  if (!hasNutrition || nutritionSource === "estimated") {
    const learned = await getLearnedFoods();
    const estimate = estimateMacros(
      // Only the chosen option in each slot is what you're actually eating.
      selectedLines(slots).map(parseIngredientLine),
      input.servings,
      learned,
    );
    if (estimate.matched > 0) {
      nutrition = estimate.perServing;
      nutritionSource = "estimated";
    } else if (nutritionSource === "estimated") {
      // The old estimate was for ingredients that are gone; showing it now
      // would be a number about a different recipe.
      nutrition = null;
      nutritionSource = null;
    }
  }

  const base = {
    title: input.title.trim() || "Untitled recipe",
    imageUrl: input.imageUrl?.trim() || null,
    sourceUrl: input.sourceUrl?.trim() || null,
    sourceName: input.sourceName?.trim() || null,
    servings: Math.min(99, Math.max(1, Math.round(input.servings || 1))),
    prepMinutes: cleanMinutes(input.prepMinutes),
    cookMinutes: cleanMinutes(input.cookMinutes),
    tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    method: input.method?.trim() || null,
    notes: input.notes?.trim() || null,
    calories: nutrition?.calories ?? null,
    proteinG: nutrition?.proteinG ?? null,
    carbsG: nutrition?.carbsG ?? null,
    fatG: nutrition?.fatG ?? null,
    fiberG: nutrition?.fiberG ?? null,
    sugarG: nutrition?.sugarG ?? null,
    sodiumMg: nutrition?.sodiumMg ?? null,
    nutritionSource,
    ...(input.mealPeriods !== undefined
      ? { mealPeriods: [...new Set(input.mealPeriods.filter(isMealPeriod))] }
      : {}),
    ...(input.photoCrop
      ? {
          photoFocusX: clamp(input.photoCrop.x, 0, 100),
          photoFocusY: clamp(input.photoCrop.y, 0, 100),
          photoZoom: clamp(input.photoCrop.zoom, 1, 4),
        }
      : {}),
    updatedAt: new Date(),
  };

  let recipeId: number;

  if (input.id) {
    await renamePlanned(input.id, base.title);
    await db.update(recipes).set(base).where(eq(recipes.id, input.id));
    recipeId = input.id;
  } else {
    const [row] = await db.insert(recipes).values(base).returning({ id: recipes.id });
    recipeId = row.id;
  }

  await writeIngredients(recipeId, slots);
  // The estimate above can't see hand-entered numbers carried onto the new
  // rows, so settle it again now that they're written.
  await refreshEstimate(recipeId);
  await rebuildAutoList();

  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
  return recipeId;
}

/** Inline edits from the recipe page, which never round-trip the whole form. */
/**
 * Feedback r8b: a planned meal carries its own copy of the name, so a rename has to reach it too, or it looks lost on
 * Plan. A meal Claude named differently from its recipe ("Leftover chili") keeps its name. Runs before the recipe changes.
 */
async function renamePlanned(recipeId: number, next: string) {
  const [old] = await db.select({ title: recipes.title }).from(recipes).where(eq(recipes.id, recipeId));
  if (!old || old.title === next) return;
  await db.update(planMeals).set({ title: next }).where(and(eq(planMeals.recipeId, recipeId), eq(planMeals.title, old.title)));
}

export async function updateRecipeField(
  id: number,
  field: "method" | "notes" | "title",
  value: string,
) {
  const trimmed = value.trim();
  if (field === "title") await renamePlanned(id, trimmed || "Untitled recipe");
  await db
    .update(recipes)
    .set({
      ...(field === "method" ? { method: trimmed || null } : {}),
      ...(field === "notes" ? { notes: trimmed || null } : {}),
      ...(field === "title" ? { title: trimmed || "Untitled recipe" } : {}),
      updatedAt: new Date(),
    })
    .where(eq(recipes.id, id));
  revalidatePath(`/recipes/${id}`);
  revalidatePath("/");
}

/**
 * Hand-entered nutrition for one ingredient line, for when the nutrition
 * table has no match for it. Stored on the line itself so it feeds straight
 * back into the recipe's estimate. Always the whole entry at once — passing
 * null clears every field, reverting the line back to an estimate.
 */
export async function setIngredientNutrition(
  ingredientId: number,
  recipeId: number,
  macros: MacroOverride | null,
) {
  const [ingredient] = await db
    .update(ingredients)
    .set({
      caloriesOverride: macros?.calories ?? null,
      proteinOverride: macros?.proteinG ?? null,
      carbsOverride: macros?.carbsG ?? null,
      fatOverride: macros?.fatG ?? null,
      fiberOverride: macros?.fiberG ?? null,
      sugarOverride: macros?.sugarG ?? null,
    })
    // Scoped to the recipe, so an id from another recipe can't be written to.
    .where(and(eq(ingredients.id, ingredientId), eq(ingredients.recipeId, recipeId)))
    .returning();

  // A filled-in override is a lesson, not just a fix for this one line — it's
  // taught by name, so the next recipe that calls for the same ingredient
  // (at whatever quantity) gets it too. Clearing an override only undoes it
  // for this line; it doesn't make the app forget the lesson.
  if (macros && ingredient?.name) {
    const learned = toLearnedEntry(ingredient.quantity, ingredient.unit, macros);
    // A portion ("Parmesan", no amount) never overwrites a lesson that scales
    // by weight or volume — that one is more useful to keep.
    const [existing] = learned?.unitLabel === PORTION_UNIT
      ? await db
          .select({ unitLabel: learnedIngredients.unitLabel })
          .from(learnedIngredients)
          .where(eq(learnedIngredients.name, normalizeIngredientName(ingredient.name)))
      : [];
    if (learned && (!existing || existing.unitLabel === PORTION_UNIT)) {
      await db
        .insert(learnedIngredients)
        .values({
          name: normalizeIngredientName(ingredient.name),
          unitFamily: learned.unitFamily,
          unitLabel: learned.unitLabel,
          caloriesPerBase: learned.perBase.calories,
          proteinPerBase: learned.perBase.proteinG,
          carbsPerBase: learned.perBase.carbsG,
          fatPerBase: learned.perBase.fatG,
          fiberPerBase: learned.perBase.fiberG,
          sugarPerBase: learned.perBase.sugarG,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: learnedIngredients.name,
          set: {
            unitFamily: learned.unitFamily,
            unitLabel: learned.unitLabel,
            caloriesPerBase: learned.perBase.calories,
            proteinPerBase: learned.perBase.proteinG,
            carbsPerBase: learned.perBase.carbsG,
            fatPerBase: learned.perBase.fatG,
            fiberPerBase: learned.perBase.fiberG,
            sugarPerBase: learned.perBase.sugarG,
            updatedAt: new Date(),
          },
        });
    }
  }

  await refreshEstimate(recipeId);
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

/**
 * Stops trusting the recipe site's calorie total and adds up the ingredients
 * instead, so the numbers you've set per ingredient count.
 */
export async function switchToIngredientNutrition(recipeId: number) {
  await db
    .update(recipes)
    .set({ nutritionSource: "estimated" })
    .where(eq(recipes.id, recipeId));
  await refreshEstimate(recipeId);
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

/**
 * Your own per-serving calorie total, which wins over both the recipe site's
 * and the ingredients' — until you switch back to adding up the ingredients.
 */
export async function setRecipeCalories(recipeId: number, calories: number) {
  if (!Number.isFinite(calories) || calories < 0) return;
  await db
    .update(recipes)
    .set({ calories: Math.round(calories), nutritionSource: "manual", updatedAt: new Date() })
    .where(eq(recipes.id, recipeId));
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

/** Deletes it and stays put, for the sheet over the wheel. */
export async function removeRecipe(id: number) {
  await db.delete(recipes).where(eq(recipes.id, id));
  await rebuildAutoList();
  revalidatePath("/");
}

export async function deleteRecipe(id: number) {
  await removeRecipe(id);
  redirect("/");
}

/** Where the round photo is centred, and how far in. */
export async function setPhotoCrop(id: number, crop: PhotoCrop) {
  await db
    .update(recipes)
    .set({ photoFocusX: clamp(crop.x, 0, 100), photoFocusY: clamp(crop.y, 0, 100), photoZoom: clamp(crop.zoom, 1, 4), updatedAt: new Date() })
    .where(eq(recipes.id, id));
  revalidatePath("/");
  revalidatePath(`/recipes/${id}`);
}

/** Puts a recipe's photo on another plate. */
export async function setPlate(id: number, plate: PlateName) {
  if (!isPlate(plate)) return;
  await db.update(recipes).set({ plate, updatedAt: new Date() }).where(eq(recipes.id, id));
  revalidatePath("/");
  revalidatePath(`/recipes/${id}`);
}

export async function toggleFavorite(id: number, value: boolean) {
  await db.update(recipes).set({ isFavorite: value }).where(eq(recipes.id, id));
  revalidatePath("/");
  revalidatePath(`/recipes/${id}`);
}

/* ---------------------------------------------------------------- lists --- */

export async function createList(name: string): Promise<number> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Give the list a name.");

  const [{ next }] = await db
    .select({ next: sql<number>`(COALESCE(MAX(${lists.position}), -1) + 1)::int` })
    .from(lists);

  const [row] = await db
    .insert(lists)
    .values({ name: trimmed, position: next })
    .returning({ id: lists.id });

  revalidatePath("/lists");
  return row.id;
}

export async function renameList(id: number, name: string) {
  const trimmed = name.trim();
  if (!trimmed) return;
  await db.update(lists).set({ name: trimmed }).where(eq(lists.id, id));
  revalidatePath("/lists");
}

export async function deleteList(id: number) {
  const [list] = await db.select().from(lists).where(eq(lists.id, id));
  // "To Make" is the one the groceries are built from; deleting it would only
  // recreate itself, emptier.
  if (!list || list.isDefault) return;

  await db.delete(lists).where(eq(lists.id, id));
  revalidatePath("/lists");
  revalidatePath("/");
}

/** Sets exactly which lists a recipe belongs to. */
export async function setRecipeLists(recipeId: number, listIds: number[]) {
  await db.delete(listMembers).where(eq(listMembers.recipeId, recipeId));
  if (listIds.length) {
    await db
      .insert(listMembers)
      .values(listIds.map((listId) => ({ recipeId, listId })));
  }

  await rebuildAutoList();
  revalidatePath("/lists");
  revalidatePath("/groceries");
  revalidatePath(`/recipes/${recipeId}`);
}

export async function clearList(listId: number) {
  await db.delete(listMembers).where(eq(listMembers.listId, listId));
  await rebuildAutoList();
  revalidatePath("/lists");
  revalidatePath("/groceries");
}

/* ------------------------------------------------------------ groceries --- */

/**
 * Rebuilds the auto grocery list from the default "To Make" recipe list.
 *
 * Runs on every change to that list rather than behind a button, so the
 * groceries are simply correct whenever you look at them. Hand-added items
 * survive, and so do checkmarks on items still needed — changing your mind
 * about dinner shouldn't cost you the aisles you already walked.
 */
export async function rebuildAutoList() {
  // Two rebuilds at once (a fast double-tap, two tabs) would both delete and
  // then both insert, doubling the list. One at a time, via a lock that
  // lasts until the transaction commits, so the second reads the first's result.
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${AUTO_LIST_LOCK})`);

    const list = await ensureAutoList(tx);
    const rows = await getPlanIngredients(tx);

    const existing = await tx
      .select()
      .from(groceryItems)
      .where(eq(groceryItems.listId, list.id));

    const previouslyChecked = new Set(
      existing.filter((item) => item.checked).map((item) => item.name.toLowerCase()),
    );

    const generated = aggregateGroceries(rows).map((item, index) => ({
      listId: list.id,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      detail: item.detail,
      position: index,
      checked: previouslyChecked.has(item.name.toLowerCase()),
      isManual: false,
    }));

    await tx
      .delete(groceryItems)
      .where(and(eq(groceryItems.listId, list.id), eq(groceryItems.isManual, false)));

    if (generated.length) await tx.insert(groceryItems).values(generated);
  });

  revalidatePath("/groceries");
}

const AUTO_LIST_LOCK = 7_302_001;

export async function createGroceryList(name: string): Promise<number> {
  const trimmed = name.trim() || "New list";

  const [{ next }] = await db
    .select({ next: sql<number>`(COALESCE(MAX(${groceryLists.position}), -1) + 1)::int` })
    .from(groceryLists);

  const [row] = await db
    .insert(groceryLists)
    .values({ name: trimmed, isAuto: false, position: next })
    .returning({ id: groceryLists.id });

  revalidatePath("/groceries");
  return row.id;
}

export async function renameGroceryList(id: number, name: string) {
  const trimmed = name.trim();
  if (!trimmed) return;
  await db.update(groceryLists).set({ name: trimmed }).where(eq(groceryLists.id, id));
  revalidatePath("/groceries");
}

export async function deleteGroceryList(id: number) {
  const [list] = await db.select().from(groceryLists).where(eq(groceryLists.id, id));
  // The auto list is the one that's always there; deleting it would only
  // recreate itself on the next plan change, emptier.
  if (!list || list.isAuto) return;

  await db.delete(groceryLists).where(eq(groceryLists.id, id));
  revalidatePath("/groceries");
}

export async function addGroceryItem(listId: number, text: string) {
  const trimmed = text.trim();
  if (!trimmed) return;

  const [{ next }] = await db
    .select({ next: sql<number>`(COALESCE(MAX(${groceryItems.position}), -1) + 1)::int` })
    .from(groceryItems)
    .where(eq(groceryItems.listId, listId));

  // "basmati rice, 2 kg": the amount can come last, the way the list itself writes it.
  const { name, quantity, unit } = groceryFromText(trimmed);

  await db.insert(groceryItems).values({
    listId,
    name,
    quantity,
    unit,
    detail: null,
    position: next,
    isManual: true,
  });

  revalidatePath("/groceries");
}

export async function toggleGroceryItem(id: number, checked: boolean) {
  await db.update(groceryItems).set({ checked }).where(eq(groceryItems.id, id));
  revalidatePath("/groceries");
}

export async function renameGroceryItem(id: number, name: string) {
  const trimmed = name.trim();
  if (!trimmed) return;
  await db.update(groceryItems).set({ name: trimmed }).where(eq(groceryItems.id, id));
  revalidatePath("/groceries");
}

export async function deleteGroceryItem(id: number) {
  await db.delete(groceryItems).where(eq(groceryItems.id, id));
  revalidatePath("/groceries");
}

export async function clearCheckedItems(listId: number) {
  await db
    .delete(groceryItems)
    .where(and(eq(groceryItems.listId, listId), eq(groceryItems.checked, true)));
  revalidatePath("/groceries");
}

/* -------------------------------------------------------------- photos --- */

export async function setCoverPhoto(photoId: number, recipeId: number) {
  await db
    .update(photos)
    .set({ isCover: false })
    .where(and(eq(photos.recipeId, recipeId), eq(photos.isCover, true)));
  await db
    .update(photos)
    .set({ isCover: true })
    .where(and(eq(photos.id, photoId), eq(photos.recipeId, recipeId)));

  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

export async function updatePhotoCaption(
  photoId: number,
  recipeId: number,
  caption: string,
) {
  await db
    .update(photos)
    .set({ caption: caption.trim() || null })
    .where(and(eq(photos.id, photoId), eq(photos.recipeId, recipeId)));
  revalidatePath(`/recipes/${recipeId}`);
}

/* ------------------------------------------------------------- made it --- */

/** Log that you made it — now. Feeds the "22× made" count and "last time". */
export async function logCook(recipeId: number) {
  await db.insert(cooks).values({ recipeId });
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

/**
 * Take back the most recent "made it" — for the tap you didn't mean. Only
 * ever removes one row, so the history before it stays intact.
 */
export async function undoLastCook(recipeId: number) {
  await db.execute(sql`
    DELETE FROM ${cooks} WHERE ${cooks.id} = (
      SELECT ${cooks.id} FROM ${cooks}
      WHERE ${cooks.recipeId} = ${recipeId}
      ORDER BY ${cooks.cookedAt} DESC LIMIT 1
    )`);
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

/** Which parts of the day this recipe belongs to; none takes it off Today. */
export async function setMealPeriods(recipeId: number, periods: string[]) {
  const value = [...new Set(periods.filter(isMealPeriod))];
  await db.update(recipes).set({ mealPeriods: value }).where(eq(recipes.id, recipeId));
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

/**
 * How many servings the recipe makes. An estimate is simply re-split; a total
 * from the site or typed in by hand is per serving of the old count, so it's
 * rescaled to keep the whole pot's calories the same.
 */
export async function setServings(recipeId: number, servings: number) {
  const next = Math.min(99, Math.max(1, Math.round(servings || 1)));
  const [recipe] = await db.select().from(recipes).where(eq(recipes.id, recipeId));
  if (!recipe || recipe.servings === next) return;

  const fixed = recipe.nutritionSource && recipe.nutritionSource !== "estimated";
  const ratio = recipe.servings / next;
  const rescale = (v: number | null) => (v == null ? null : v * ratio);
  await db
    .update(recipes)
    .set({
      servings: next,
      ...(fixed
        ? {
            calories: rescale(recipe.calories),
            proteinG: rescale(recipe.proteinG),
            carbsG: rescale(recipe.carbsG),
            fatG: rescale(recipe.fatG),
            fiberG: rescale(recipe.fiberG),
            sugarG: rescale(recipe.sugarG),
            sodiumMg: rescale(recipe.sodiumMg),
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(recipes.id, recipeId));
  await refreshEstimate(recipeId);
  revalidatePath(`/recipes/${recipeId}`);
  revalidatePath("/");
}

/* ----------------------------------------------------------------- slots --- */

/**
 * An estimated total follows the selected options, so switching salmon for
 * tofu moves the calories. Imported or hand-typed totals are left alone.
 */
async function refreshEstimate(recipeId: number) {
  const [recipe] = await db
    .select({ servings: recipes.servings, source: recipes.nutritionSource })
    .from(recipes)
    .where(eq(recipes.id, recipeId));
  if (!recipe || (recipe.source && recipe.source !== "estimated")) return;

  const rows = await db
    .select()
    .from(ingredients)
    .where(and(eq(ingredients.recipeId, recipeId), eq(ingredients.selected, true)));
  const learned = await getLearnedFoods();
  const estimate = estimateMacros(
    rows.map((row) => ({
      ...parseIngredientLine(row.raw),
      override:
        row.caloriesOverride != null
          ? {
              calories: row.caloriesOverride,
              proteinG: row.proteinOverride,
              carbsG: row.carbsOverride,
              fatG: row.fatOverride,
              fiberG: row.fiberOverride,
              sugarG: row.sugarOverride,
            }
          : null,
    })),
    recipe.servings,
    learned,
  );
  // Nothing picked at all is a real (empty) answer. Picks that match nothing
  // aren't an answer either way: clear the old number rather than show the
  // last selection's calories as this one's.
  if (!estimate.matched && rows.length) {
    await db
      .update(recipes)
      .set({ ...EMPTY_MACROS, nutritionSource: null })
      .where(eq(recipes.id, recipeId));
    return;
  }
  await db
    .update(recipes)
    .set({ ...estimate.perServing, nutritionSource: "estimated" })
    .where(eq(recipes.id, recipeId));
}

/** Add this option to its slot's picks, or take it out — a slot can hold several, or none. */
export async function toggleOption(ingredientId: number, recipeId: number) {
  const [row] = await db
    .select({ selected: ingredients.selected })
    .from(ingredients)
    .where(eq(ingredients.id, ingredientId));
  if (!row) return;
  await db
    .update(ingredients)
    .set({ selected: !row.selected })
    .where(eq(ingredients.id, ingredientId));
  await refreshEstimate(recipeId);
  await rebuildAutoList();
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

/** Feedback r6: "tap between ingredient choices": this option, and only this one, is its slot's pick. */
export async function chooseOption(ingredientId: number, recipeId: number) {
  const rows = await db
    .select({ id: ingredients.id, slot: ingredients.slot, name: ingredients.name, raw: ingredients.raw, selected: ingredients.selected })
    .from(ingredients)
    .where(eq(ingredients.recipeId, recipeId))
    .orderBy(ingredients.position);
  const slot = choiceSlots(rows).find((s) => s.options.some((o) => o.id === ingredientId));
  if (!slot || slot.options.length < 2) return;
  const chosen = afterTap(slot.options, ingredientId);
  await db
    .update(ingredients)
    .set({ selected: sql`${inArray(ingredients.id, chosen)}` })
    .where(and(eq(ingredients.recipeId, recipeId), inArray(ingredients.id, slot.options.map((o) => o.id))));
  await refreshEstimate(recipeId);
  await rebuildAutoList();
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

/** A new alternative for a slot, straight from the dashed + pill. */
export async function addOption(recipeId: number, slot: string, line: string) {
  const trimmed = line.trim();
  if (!trimmed) return;
  const parsed = parseIngredientLine(trimmed);
  const [{ max, inSlot }] = await db
    .select({
      max: sql<number>`coalesce(max(${ingredients.position}), -1)::int`,
      inSlot: sql<number>`count(*) filter (where ${ingredients.slot} = ${slot})::int`,
    })
    .from(ingredients)
    .where(eq(ingredients.recipeId, recipeId));
  await db.insert(ingredients).values({
    recipeId,
    position: max + 1,
    raw: parsed.raw,
    quantity: parsed.quantity,
    unit: parsed.unit,
    name: parsed.name,
    note: parsed.note,
    slot,
    // The first option in a brand-new slot is the chosen one by definition.
    selected: inSlot === 0,
  });
  if (inSlot === 0) {
    await refreshEstimate(recipeId);
    // It's selected, so it's something to buy if the recipe is in To Make.
    await rebuildAutoList();
  }
  revalidatePath(`/recipes/${recipeId}`);
}

/* ------------------------------------------- the sheet's inline edits --- */

async function ingredientsChanged(recipeId: number) {
  await refreshEstimate(recipeId);
  await rebuildAutoList();
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

const parsedLine = (line: string) => {
  const { raw, quantity, unit, name, note } = parseIngredientLine(line.trim());
  return { raw, quantity, unit, name, note };
};

/** Feedback r8: one line rewritten in place. It keeps its slot, so its choices stay with it. */
export async function updateIngredientLine(ingredientId: number, recipeId: number, line: string) {
  if (!line.trim()) return;
  await db
    .update(ingredients)
    // Hand-entered nutrition was for the old amount of the old food.
    .set({ ...parsedLine(line), caloriesOverride: null, proteinOverride: null, carbsOverride: null, fatOverride: null, fiberOverride: null, sugarOverride: null })
    .where(and(eq(ingredients.id, ingredientId), eq(ingredients.recipeId, recipeId)));
  await ingredientsChanged(recipeId);
}

/** A new last ingredient. Its slot name must be its own, or it would read as a choice for another one. */
export async function addIngredientLine(recipeId: number, line: string) {
  if (!line.trim()) return null;
  const parsed = parsedLine(line);
  const rows = await db.select({ slot: ingredients.slot, name: ingredients.name, raw: ingredients.raw, position: ingredients.position }).from(ingredients).where(eq(ingredients.recipeId, recipeId));
  const taken = new Set(rows.map((r) => (r.slot?.trim() || r.name || r.raw).toLowerCase()));
  const base = parsed.name || parsed.raw;
  let slot = base;
  for (let n = 2; taken.has(slot.toLowerCase()); n++) slot = `${base} (${n})`;
  const [row] = await db
    .insert(ingredients)
    .values({ recipeId, position: Math.max(-1, ...rows.map((r) => r.position)) + 1, ...parsed, slot, selected: true })
    .returning();
  await ingredientsChanged(recipeId);
  return row;
}

/** Feedback r9: something that could go in this ingredient's place. It starts out not chosen. */
export async function addSwap(ingredientId: number, recipeId: number, line: string) {
  if (!line.trim()) return;
  const rows = await db.select().from(ingredients).where(eq(ingredients.recipeId, recipeId));
  const row = rows.find((r) => r.id === ingredientId);
  if (!row) return;
  let slot = row.slot?.trim();
  if (!slot) {
    // Without a slot of its own it would share one with any other line of the same food.
    const base = row.name || row.raw;
    const taken = new Set(rows.filter((r) => r.id !== row.id).map((r) => (r.slot?.trim() || r.name || r.raw).toLowerCase()));
    slot = base;
    for (let n = 2; taken.has(slot.toLowerCase()); n++) slot = `${base} (${n})`;
    await db.update(ingredients).set({ slot }).where(eq(ingredients.id, row.id));
  }
  await db.insert(ingredients).values({ recipeId, position: Math.max(...rows.map((r) => r.position)) + 1, ...parsedLine(line), slot, selected: false });
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

export async function removeIngredient(ingredientId: number, recipeId: number) {
  const rows = await db.select().from(ingredients).where(eq(ingredients.recipeId, recipeId)).orderBy(ingredients.position, ingredients.id);
  const next = nextPick(rows, ingredientId);
  await db.delete(ingredients).where(and(eq(ingredients.id, ingredientId), eq(ingredients.recipeId, recipeId)));
  if (next) await db.update(ingredients).set({ selected: true }).where(eq(ingredients.id, next.id));
  await ingredientsChanged(recipeId);
}

/** Undo for removeIngredient: the same line, choices and numbers, in its old place. */
export async function restoreIngredient(recipeId: number, row: Ingredient) {
  const [back] = await db
    .insert(ingredients)
    .values({
      recipeId,
      position: row.position,
      ...parsedLine(row.raw),
      slot: row.slot,
      selected: row.selected,
      caloriesOverride: row.caloriesOverride,
      proteinOverride: row.proteinOverride,
      carbsOverride: row.carbsOverride,
      fatOverride: row.fatOverride,
      fiberOverride: row.fiberOverride,
      sugarOverride: row.sugarOverride,
    })
    .returning();
  await ingredientsChanged(recipeId);
  return back;
}

/* --------------------------------------------------- half, double, 4x --- */

const PER_SERVING = ["calories", "proteinG", "carbsG", "fatG", "fiberG", "sugarG", "sodiumMg"] as const;
const MEAL_MACROS = ["calories", "proteinG", "carbsG", "fatG", "fiberG"] as const;
type Numbers<K extends string> = Record<K, number | null>;
const times = <K extends string>(row: Numbers<K>, keys: readonly K[], by: number) =>
  Object.fromEntries(keys.map((k) => [k, row[k] == null ? null : row[k]! * by])) as Numbers<K>;
const only = <K extends string>(row: Numbers<K>, keys: readonly K[]) => times(row, keys, 1);

/** What a recipe was before it was scaled, so Undo puts every line back exactly as it was written. */
export type BeforeScale = {
  servings: number;
  nutrition: Numbers<(typeof PER_SERVING)[number]>;
  /** `now` is the line as scaled: one that has been rewritten since is left alone. */
  lines: ({ id: number; raw: string; now: string } & Numbers<(typeof OVERRIDE_COLUMNS)[number]>)[];
  meals: ({ id: number } & Numbers<(typeof MEAL_MACROS)[number]>)[];
};

/**
 * Ellie, Dec 26: "make it easier to half and double ... quadruple". Every amount in the recipe times `factor`, and the
 * servings with it, so a serving stays the same size. Half of 1 serving is still 1, with half the calories; meals still
 * in the plan take that number too.
 */
export async function scaleRecipe(recipeId: number, factor: number): Promise<BeforeScale | null> {
  if (!(SCALES as readonly number[]).includes(factor)) throw new Error("That isn't a size.");
  const before = await db.transaction(async (tx) => {
    // Locked, so two quick taps scale one after the other.
    const [recipe] = await tx.select().from(recipes).where(eq(recipes.id, recipeId)).for("update");
    if (!recipe) return null;
    const rows = await tx.select().from(ingredients).where(eq(ingredients.recipeId, recipeId));
    const per = perServingFactor(recipe.servings, factor);
    const fixed = recipe.nutritionSource && recipe.nutritionSource !== "estimated";
    for (const row of rows) {
      await tx
        .update(ingredients)
        .set({ ...parsedLine(scaleLine(row.raw, factor)), ...times(row, OVERRIDE_COLUMNS, factor) })
        .where(eq(ingredients.id, row.id));
    }
    await tx
      .update(recipes)
      .set({ servings: scaleServings(recipe.servings, factor), ...(fixed ? times(recipe, PER_SERVING, per) : {}), updatedAt: new Date() })
      .where(eq(recipes.id, recipeId));
    const meals = per === 1 ? [] : await tx.select().from(planMeals).where(and(eq(planMeals.recipeId, recipeId), eq(planMeals.status, "queued")));
    for (const meal of meals) await tx.update(planMeals).set(times(meal, MEAL_MACROS, per)).where(eq(planMeals.id, meal.id));
    return {
      servings: recipe.servings,
      nutrition: only(recipe, PER_SERVING),
      lines: rows.map((r) => ({ id: r.id, raw: r.raw, now: parsedLine(scaleLine(r.raw, factor)).raw, ...only(r, OVERRIDE_COLUMNS) })),
      meals: meals.map((m) => ({ id: m.id, ...only(m, MEAL_MACROS) })),
    };
  });
  if (before) await ingredientsChanged(recipeId);
  return before;
}

/** Undo for scaleRecipe. A line rewritten or removed since stays that way. */
export async function unscaleRecipe(recipeId: number, before: BeforeScale) {
  await db.transaction(async (tx) => {
    for (const line of before.lines) {
      await tx
        .update(ingredients)
        .set({ ...parsedLine(line.raw), ...only(line, OVERRIDE_COLUMNS) })
        .where(and(eq(ingredients.id, line.id), eq(ingredients.recipeId, recipeId), eq(ingredients.raw, line.now)));
    }
    await tx
      .update(recipes)
      .set({ servings: scaleServings(before.servings, 1), ...only(before.nutrition, PER_SERVING), updatedAt: new Date() })
      .where(eq(recipes.id, recipeId));
    for (const meal of before.meals) {
      await tx.update(planMeals).set(only(meal, MEAL_MACROS)).where(and(eq(planMeals.id, meal.id), eq(planMeals.recipeId, recipeId)));
    }
  });
  await ingredientsChanged(recipeId);
}
