/**
 * D20: toggling picks so nothing matches clears the estimate (DB-backed).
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

t("D20: leaving out the only food it knows clears the estimate instead of keeping it", async () => {
  const r = await save({ title: "D20", ingredientLines: ["1 cup rice", "3 zzqx widgets"] });
  assert.ok((r.calories ?? 0) > 0, "estimated from rice");
  const rows = await m.db.select().from(m.s.ingredients).where(m.eq(m.s.ingredients.recipeId, r.id));
  const rice = rows.find((x) => /rice/.test(x.raw))!;
  await quiet(() => m.a.toggleOption(rice.id, r.id));
  const [after] = await m.db.select().from(m.s.recipes).where(m.eq(m.s.recipes.id, r.id));
  assert.equal(after.calories, null, "no stale rice calories");
  assert.equal(after.nutritionSource, null);
});
