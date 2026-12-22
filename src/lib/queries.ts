import {
  and,
  arrayContains,
  asc,
  desc,
  eq,
  exists,
  getTableColumns,
  ilike,
  inArray,
  or,
  sql,
} from "drizzle-orm";
import { escapeLike } from "@/lib/like";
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
  recipes,
  type GroceryItem,
  type GroceryList,
  type Ingredient,
  type Photo,
  type Recipe,
  type RecipeList,
} from "@/db/schema";
import type { LearnedFoods } from "@/lib/nutrition";

/**
 * `npm run dev:offline` sets this so the UI renders with no database at all:
 * every read comes back empty, and the two always-present lists ("To Make"
 * for recipes and groceries) are stood in for. Writes still need a database.
 */
const OFFLINE = process.env.OFFLINE_DB === "1";

const OFFLINE_DEFAULT_LIST: RecipeList = {
  id: 0,
  name: "To Make",
  isDefault: true,
  position: -1,
  createdAt: new Date(0),
};

const OFFLINE_AUTO_LIST: GroceryList = {
  id: 0,
  name: "To Make",
  isAuto: true,
  position: 0,
  createdAt: new Date(0),
};

export type FullRecipe = Recipe & {
  ingredients: Ingredient[];
  photos: Photo[];
  /** Which lists this recipe is on. */
  listIds: number[];
  cookCount: number;
  lastCookedAt: Date | null;
};

/** A recipe plus whichever photo should represent it in a grid, and how
 *  often (and how recently) it's actually been made. */
export type RecipeWithCover = Recipe & {
  coverPhotoUrl: string | null;
  cookCount: number;
  lastCookedAt: Date | null;
};

function cookStatsQuery() {
  return db
    .select({
      recipeId: cooks.recipeId,
      count: sql<number>`count(*)::int`.as("cook_count"),
      last: sql<Date>`max(${cooks.cookedAt})`.as("last_cooked_at"),
    })
    .from(cooks)
    .groupBy(cooks.recipeId)
    .as("cook_stats");
}

/**
 * One photo per recipe — the cover if you picked one, otherwise the first.
 *
 * Built as a joinable subquery rather than a correlated one written by hand:
 * inside a raw `sql` template drizzle emits column references unqualified, so
 * `photos.recipe_id = recipes.id` came out as `p.recipe_id = "id"`, which
 * Postgres happily resolved against the *inner* table. Column helpers qualify.
 */
function coverPhotoQuery() {
  return db
    .selectDistinctOn([photos.recipeId], {
      recipeId: photos.recipeId,
      url: photos.url,
    })
    .from(photos)
    .orderBy(photos.recipeId, desc(photos.isCover), asc(photos.position))
    .as("cover_photo");
}

export async function listRecipes(options?: {
  search?: string;
  listId?: number;
  meal?: string;
}): Promise<RecipeWithCover[]> {
  if (OFFLINE) return [];
  const filters = [];

  if (options?.search?.trim()) {
    const term = `%${escapeLike(options.search.trim())}%`;
    filters.push(
      or(
        ilike(recipes.title, term),
        // Matching ingredients is what makes "what can I make with leeks" work.
        exists(
          db
            .select({ one: sql`1` })
            .from(ingredients)
            .where(
              and(eq(ingredients.recipeId, recipes.id), ilike(ingredients.raw, term)),
            ),
        ),
      ),
    );
  }

  if (options?.listId) {
    filters.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(listMembers)
          .where(
            and(
              eq(listMembers.recipeId, recipes.id),
              eq(listMembers.listId, options.listId),
            ),
          ),
      ),
    );
  }

  if (options?.meal) filters.push(arrayContains(recipes.mealPeriods, [options.meal]));

  const cover = coverPhotoQuery();
  const stats = cookStatsQuery();

  const rows = await db
    .select({
      ...getTableColumns(recipes),
      coverPhotoUrl: cover.url,
      cookCount: stats.count,
      lastCookedAt: stats.last,
    })
    .from(recipes)
    .leftJoin(cover, eq(cover.recipeId, recipes.id))
    .leftJoin(stats, eq(stats.recipeId, recipes.id))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(recipes.createdAt));

  return rows.map((row) => ({
    ...row,
    cookCount: row.cookCount ?? 0,
    // Aggregates come back as strings through the pooler.
    lastCookedAt: row.lastCookedAt ? new Date(row.lastCookedAt) : null,
  }));
}

/** The first few ingredient names per recipe — the pills on a Today card. */
export async function getIngredientNames(
  recipeIds: number[],
  perRecipe = 3,
): Promise<Record<number, string[]>> {
  if (OFFLINE || !recipeIds.length) return {};
  const rows = await db
    .select({
      recipeId: ingredients.recipeId,
      name: ingredients.name,
      raw: ingredients.raw,
    })
    .from(ingredients)
    // The pills show the formula as you make it now — chosen options only.
    .where(and(inArray(ingredients.recipeId, recipeIds), eq(ingredients.selected, true)))
    .orderBy(asc(ingredients.recipeId), asc(ingredients.position));

  const out: Record<number, string[]> = {};
  for (const row of rows) {
    const list = (out[row.recipeId] ??= []);
    if (list.length < perRecipe) list.push(row.name ?? row.raw);
  }
  return out;
}

export async function getRecipe(id: number): Promise<FullRecipe | null> {
  if (OFFLINE) return null;
  const [recipe] = await db.select().from(recipes).where(eq(recipes.id, id));
  if (!recipe) return null;

  const [recipeIngredients, recipePhotos, assigned, [stats]] = await Promise.all([
    db
      .select()
      .from(ingredients)
      .where(eq(ingredients.recipeId, id))
      .orderBy(asc(ingredients.position)),
    db
      .select()
      .from(photos)
      .where(eq(photos.recipeId, id))
      .orderBy(desc(photos.isCover), asc(photos.position)),
    db
      .select({ listId: listMembers.listId })
      .from(listMembers)
      .where(eq(listMembers.recipeId, id)),
    db
      .select({
        count: sql<number>`count(*)::int`,
        last: sql<string | null>`max(${cooks.cookedAt})`,
      })
      .from(cooks)
      .where(eq(cooks.recipeId, id)),
  ]);

  return {
    ...recipe,
    ingredients: recipeIngredients,
    photos: recipePhotos,
    listIds: assigned.map((row) => row.listId),
    cookCount: stats?.count ?? 0,
    lastCookedAt: stats?.last ? new Date(stats.last) : null,
  };
}

/** Every ingredient taught so far, keyed for `estimateMacros`/`estimateIngredientMacros`. */
export async function getLearnedFoods(): Promise<LearnedFoods> {
  if (OFFLINE) return {};
  const rows = await db.select().from(learnedIngredients);
  const map: LearnedFoods = {};
  for (const row of rows) {
    map[row.name] = {
      unitFamily: row.unitFamily as LearnedFoods[string]["unitFamily"],
      unitLabel: row.unitLabel,
      perBase: {
        calories: row.caloriesPerBase,
        proteinG: row.proteinPerBase,
        carbsG: row.carbsPerBase,
        fatG: row.fatPerBase,
        fiberG: row.fiberPerBase,
        sugarG: row.sugarPerBase,
      },
    };
  }
  return map;
}

/* ---------------------------------------------------------------- lists --- */

export type ListWithCount = RecipeList & { count: number };

export async function listLists(): Promise<ListWithCount[]> {
  if (OFFLINE) return [{ ...OFFLINE_DEFAULT_LIST, count: 0 }];
  return db
    .select({
      ...getTableColumns(lists),
      count: sql<number>`count(${listMembers.recipeId})::int`,
    })
    .from(lists)
    .leftJoin(listMembers, eq(listMembers.listId, lists.id))
    .groupBy(lists.id)
    .orderBy(desc(lists.isDefault), asc(lists.position), asc(lists.id));
}

/** Lists with a few images each, for the album tiles. */
export async function listAlbums(options?: {
  search?: string;
}): Promise<(ListWithCount & { covers: string[] })[]> {
  if (OFFLINE) return [{ ...OFFLINE_DEFAULT_LIST, count: 0, covers: [] }];
  const cover = coverPhotoQuery();

  const [allLists, members] = await Promise.all([
    listLists(),
    db
      .select({
        listId: listMembers.listId,
        image: sql<string | null>`COALESCE(${cover.url}, ${recipes.imageUrl})`,
      })
      .from(listMembers)
      .innerJoin(recipes, eq(listMembers.recipeId, recipes.id))
      .leftJoin(cover, eq(cover.recipeId, recipes.id))
      .orderBy(desc(recipes.createdAt)),
  ]);

  const term = options?.search?.trim().toLowerCase();
  const listRows = term
    ? allLists.filter((l) => l.name.toLowerCase().includes(term))
    : allLists;

  return listRows.map((list) => ({
    ...list,
    covers: members
      .filter((m) => m.listId === list.id && m.image)
      .slice(0, 4)
      .map((m) => m.image as string),
  }));
}

export async function getList(id: number): Promise<ListWithCount | null> {
  const all = await listLists();
  return all.find((l) => l.id === id) ?? null;
}

/**
 * The undeletable "To Make" list, created on first use. It's the one the
 * grocery list is built from.
 */
/** Either the shared connection or a transaction, so a rebuild can read inside its lock. */
export type Executor = Pick<typeof db, "select" | "insert">;

export async function ensureDefaultList(exec: Executor = db): Promise<RecipeList> {
  if (OFFLINE) return OFFLINE_DEFAULT_LIST;
  const [existing] = await exec
    .select()
    .from(lists)
    .where(eq(lists.isDefault, true))
    .limit(1);
  if (existing) return existing;

  const [created] = await exec
    .insert(lists)
    .values({ name: "To Make", isDefault: true, position: -1 })
    .returning();
  return created;
}

/** Every ingredient the default list calls for, one batch of each recipe. */
export async function getPlanIngredients(exec: Executor = db) {
  if (OFFLINE) return [];
  const defaultList = await ensureDefaultList(exec);

  const planned = await exec
    .select({ recipeId: listMembers.recipeId, title: recipes.title })
    .from(listMembers)
    .innerJoin(recipes, eq(listMembers.recipeId, recipes.id))
    .where(eq(listMembers.listId, defaultList.id));

  if (!planned.length) return [];

  const rows = await exec
    .select({
      recipeId: ingredients.recipeId,
      name: ingredients.name,
      quantity: ingredients.quantity,
      unit: ingredients.unit,
    })
    .from(ingredients)
    .where(
      and(
        inArray(
          ingredients.recipeId,
          planned.map((p) => p.recipeId),
        ),
        // Shop for the option you've picked, not every alternative.
        eq(ingredients.selected, true),
      ),
    );

  const titles = new Map(planned.map((p) => [p.recipeId, p.title]));

  return rows.flatMap((row) => {
    const title = titles.get(row.recipeId);
    if (!title) return [];
    // One batch each: the list says "make this", not "make this twice".
    return [{ ...row, recipeTitle: title, batches: 1 }];
  });
}

/* ------------------------------------------------------------ groceries --- */

export type GroceryListWithItems = GroceryList & { items: GroceryItem[] };

export async function getGroceryLists(): Promise<GroceryListWithItems[]> {
  if (OFFLINE) return [{ ...OFFLINE_AUTO_LIST, items: [] }];
  const [rows, items] = await Promise.all([
    db
      .select()
      .from(groceryLists)
      .orderBy(
        desc(groceryLists.isAuto),
        asc(groceryLists.position),
        asc(groceryLists.id),
      ),
    db
      .select()
      .from(groceryItems)
      .orderBy(asc(groceryItems.position), asc(groceryItems.id)),
  ]);

  return rows.map((list) => ({
    ...list,
    items: items.filter((item) => item.listId === list.id),
  }));
}

/** The auto grocery list, created on first use. */
export async function ensureAutoList(exec: Executor = db): Promise<GroceryList> {
  if (OFFLINE) return OFFLINE_AUTO_LIST;
  const [existing] = await exec
    .select()
    .from(groceryLists)
    .where(eq(groceryLists.isAuto, true))
    .limit(1);
  if (existing) return existing;

  const [created] = await exec
    .insert(groceryLists)
    .values({ name: "To Make", isAuto: true, position: 0 })
    .returning();
  return created;
}
