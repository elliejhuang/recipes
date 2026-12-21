/**
 * DB-backed recipe action tests. Runs only against the throwaway `recipes_d`
 * database (see the setup note in tests/sandbox) — never anything else.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";

const enabled = /recipes_d\b/.test(process.env.DATABASE_URL ?? "");
const t = enabled ? test : test.skip;

type Mods = {
  db: typeof import("@/db").db;
  s: typeof import("@/db/schema");
  a: typeof import("@/lib/actions");
  q: typeof import("@/lib/queries");
  eq: typeof import("drizzle-orm").eq;
  sql: typeof import("drizzle-orm").sql;
};
let m: Mods;

/** Server actions call revalidatePath, which throws outside Next. */
async function quiet<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (/static generation store|revalidat|Invariant/i.test(String(e))) return undefined;
    throw e;
  }
}

async function save(input: Partial<import("@/lib/actions").RecipeInput> & { title: string }) {
  await quiet(() =>
    m.a.saveRecipe({
      servings: 2,
      ingredientLines: [],
      mealPeriods: ["main"],
      ...input,
    }),
  );
  const [row] = await m.db.select().from(m.s.recipes).where(m.eq(m.s.recipes.title, input.title));
  return row;
}

before(async () => {
  if (!enabled) return;
  const [db, s, a, q, d] = await Promise.all([
    import("@/db"),
    import("@/db/schema"),
    import("@/lib/actions"),
    import("@/lib/queries"),
    import("drizzle-orm"),
  ]);
  m = { db: db.db, s, a, q, eq: d.eq, sql: d.sql };
  await m.db.execute(m.sql`set client_min_messages = warning; 
    do $$ declare r record; begin
      for r in select tablename from pg_tables where schemaname = 'public' loop
        execute 'truncate table ' || quote_ident(r.tablename) || ' restart identity cascade';
      end loop;
    end $$;`);
});

t("D10: setCoverPhoto ignores a photo from another recipe", async () => {
  const a = await save({ title: "D10 A", ingredientLines: ["1 cup rice"] });
  const b = await save({ title: "D10 B", ingredientLines: ["1 cup rice"] });
  const [pa] = await m.db.insert(m.s.photos).values({ recipeId: a.id, storagePath: "a", url: "a", position: 0, isCover: false }).returning();
  const [pb] = await m.db.insert(m.s.photos).values({ recipeId: b.id, storagePath: "b", url: "b", position: 0, isCover: false }).returning();
  await quiet(() => m.a.setCoverPhoto(pb.id, a.id));
  const rows = await m.db.select().from(m.s.photos);
  assert.equal(rows.find((r) => r.id === pb.id)?.isCover, false, "B's photo untouched");
  assert.equal(rows.find((r) => r.id === pa.id)?.isCover, false);
  await quiet(() => m.a.setCoverPhoto(pa.id, a.id));
  assert.equal((await m.db.select().from(m.s.photos)).find((r) => r.id === pa.id)?.isCover, true);
});

t("D10: setIngredientNutrition ignores an ingredient from another recipe", async () => {
  const a = await save({ title: "D10 C", ingredientLines: ["1 cup rice"] });
  const b = await save({ title: "D10 D", ingredientLines: ["1 cup quinoa"] });
  const [ib] = await m.db.select().from(m.s.ingredients).where(m.eq(m.s.ingredients.recipeId, b.id));
  await quiet(() => m.a.setIngredientNutrition(ib.id, a.id, { calories: 999, proteinG: 1, carbsG: 1, fatG: 1, fiberG: 1, sugarG: 1 }));
  const [after] = await m.db.select().from(m.s.ingredients).where(m.eq(m.s.ingredients.id, ib.id));
  assert.equal(after.caloriesOverride, null);
});

t("D11: a failed save keeps the recipe's old ingredients", async () => {
  const r = await save({ title: "D11", ingredientLines: ["1 cup rice", "2 eggs"] });
  await assert.rejects(
    m.a.saveRecipe({
      id: r.id, title: "D11", servings: 2, mealPeriods: ["main"],
      ingredientLines: ["1 cup rice", "bad\u0000line"],
    }),
  );
  const rows = await m.db.select().from(m.s.ingredients).where(m.eq(m.s.ingredients.recipeId, r.id));
  assert.equal(rows.length, 2);
});

t("D12: concurrent grocery rebuilds don't duplicate items", async () => {
  const r = await save({ title: "D12", ingredientLines: ["2 eggs", "1 cup flour", "1 lemon"] });
  const list = await m.q.ensureDefaultList();
  await m.db.insert(m.s.listMembers).values({ listId: list.id, recipeId: r.id });
  await Promise.all(Array.from({ length: 12 }, () => quiet(() => m.a.rebuildAutoList())));
  const auto = await m.q.ensureAutoList();
  const items = await m.db.select().from(m.s.groceryItems).where(m.eq(m.s.groceryItems.listId, auto.id));
  const names = items.map((i) => i.name);
  assert.equal(new Set(names).size, names.length, `duplicates in ${names.join(", ")}`);
  assert.equal(items.length, 3);
});

t("D13: a first option in a new slot reaches the grocery list", async () => {
  const r = await save({ title: "D13", ingredientLines: ["1 cup oats"] });
  const list = await m.q.ensureDefaultList();
  await m.db.insert(m.s.listMembers).values({ listId: list.id, recipeId: r.id });
  await quiet(() => m.a.rebuildAutoList());
  await quiet(() => m.a.addOption(r.id, "Topping", "1 banana"));
  const auto = await m.q.ensureAutoList();
  const items = await m.db.select().from(m.s.groceryItems).where(m.eq(m.s.groceryItems.listId, auto.id));
  assert.ok(items.some((i) => /banana/i.test(i.name)), items.map((i) => i.name).join(", "));
});

t("D14: re-saving with ingredients that match nothing drops the stale estimate", async () => {
  const first = await save({ title: "D14", ingredientLines: ["1 cup rice"] });
  assert.ok((first.calories ?? 0) > 0, "estimated from rice");
  await quiet(() =>
    m.a.saveRecipe({
      id: first.id, title: "D14", servings: 2, mealPeriods: ["main"],
      ingredientLines: ["3 zzqx widgets"],
      nutrition: { calories: first.calories, proteinG: first.proteinG, carbsG: first.carbsG, fatG: first.fatG, fiberG: first.fiberG, sugarG: first.sugarG, sodiumMg: first.sodiumMg },
      nutritionSource: "estimated",
    }),
  );
  const [after] = await m.db.select().from(m.s.recipes).where(m.eq(m.s.recipes.id, first.id));
  assert.equal(after.calories, null);
  assert.equal(after.nutritionSource, null);
});

t("D15: bad numbers are cleaned, not stored or thrown on", async () => {
  const r = await save({
    title: "D15",
    ingredientLines: ["1 cup rice"],
    servings: 5000,
    prepMinutes: 12.5,
    cookMinutes: Number.NaN,
    nutrition: { calories: -50, proteinG: Number.NaN, carbsG: 10, fatG: null, fiberG: null, sugarG: null, sodiumMg: -1 },
    nutritionSource: "manual",
  });
  assert.equal(r.servings, 99);
  assert.equal(r.prepMinutes, 13);
  assert.equal(r.cookMinutes, null);
  assert.equal(r.calories, null);
  assert.equal(r.proteinG, null);
  assert.equal(r.carbsG, 10);
  assert.equal(r.sodiumMg, null);
});

t("D19: searching for % or _ matches them literally", async () => {
  await save({ title: "100% juice", ingredientLines: ["1 cup juice"] });
  await save({ title: "1000 oranges", ingredientLines: ["1 cup oranges"] });
  await save({ title: "snake_case stew", ingredientLines: ["1 cup stew"] });
  await save({ title: "snakeXcase soup", ingredientLines: ["1 cup soup"] });
  const titles = async (s: string) => (await m.q.listRecipes({ search: s })).map((r) => r.title);
  assert.deepEqual(await titles("100%"), ["100% juice"]);
  assert.deepEqual(await titles("snake_case"), ["snake_case stew"]);
});
