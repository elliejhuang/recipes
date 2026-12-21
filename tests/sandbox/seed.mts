/**
 * Fills the sandbox with a realistic week (via the real importWeek) and a few
 * stand-alone recipes (via the real saveRecipe). Refuses any non-sandbox DB.
 */
const url = process.env.DATABASE_URL ?? "";
if (!/127\.0\.0\.1:54329/.test(url)) throw new Error(`Refusing to seed a non-sandbox database: ${url}`);

const { db } = await import("@/db");
const { sql } = await import("drizzle-orm");
const { parseWeek } = await import("@/lib/plan/format");
const { importWeek } = await import("@/lib/plan/server");
const { saveRecipe } = await import("@/lib/actions");

// Start clean every time so tests see the same data.
await db.execute(sql`
  do $$ declare r record; begin
    for r in select tablename from pg_tables where schemaname = 'public' loop
      execute 'truncate table ' || quote_ident(r.tablename) || ' restart identity cascade';
    end loop;
  end $$;`);

const p = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
// Pinned so tests don't change meaning at midnight or on a new week. E2E tests
// set the browser clock to the same day (tests/e2e/helpers.ts SANDBOX_TODAY).
const [ty, tm, td] = (process.env.SANDBOX_TODAY ?? "2026-12-16").split("-").map(Number);
const monday = new Date(ty, tm - 1, td, 12);
monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
const day = (i: number) => { const d = new Date(monday); d.setDate(d.getDate() + i); return iso(d); };

const m = (calories: number, protein_g: number, fat_g: number, fiber_g: number, carbs_g = 40) => ({ calories, protein_g, carbs_g, fat_g, fiber_g });
const meals: unknown[] = [];
const names = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
for (let i = 0; i < 7; i++) {
  const n = names[i];
  meals.push(
    { id: `${n}-breakfast`, date: day(i), period: "breakfast", title: i % 2 ? "Greek yogurt, berries, walnuts" : "Veggie scramble on rye", servings: 1, minutes: 8,
      ingredients: [{ item: "170 g plain Greek yogurt, 2%", swaps: ["170 g skyr"] }, { item: "75 g blueberries" }, "15 g walnuts"],
      steps: ["Spoon yogurt into a bowl.", "Top with berries and walnuts."], macros: m(340, 26, 14, 5),
      alternates: [{ title: "Overnight oats with chia", servings: 1, minutes: 5, ingredients: ["40 g rolled oats", "10 g chia seeds", "200 ml milk"], steps: ["Stir, chill overnight."], macros: m(380, 20, 12, 10) }] },
    { id: `${n}-lunch`, date: day(i), period: "lunch", title: i === 2 ? "Leftover chicken and broccoli" : "Chicken, farro and cucumber salad", servings: 1, minutes: 15,
      leftover_of: i === 2 ? "tue-dinner" : null,
      ingredients: [{ item: "150 g chicken breast, cooked", swaps: ["150 g firm tofu"] }, "60 g farro, dry", "100 g cucumber", "15 ml olive oil (1 tbsp)"],
      steps: ["Cook farro 25 min in salted water.", "Slice cucumber and chicken.", "Toss with oil and lemon."], macros: m(520, 41, 18, 9),
      alternates: [{ title: "Lentil soup with a soft egg", servings: 1, minutes: 25, ingredients: ["80 g red lentils", "1 large egg"], steps: ["Simmer lentils 20 min.", "Boil egg 6.5 min."], macros: m(450, 30, 14, 14) },
        { title: "Tuna white bean tartine", servings: 1, minutes: 10, ingredients: ["1 can tuna", "120 g white beans", "1 slice sourdough"], steps: ["Mash beans with tuna.", "Pile on toast."], macros: m(430, 33, 15, 8) }] },
    { id: `${n}-snack`, date: day(i), period: "snack", title: "Cottage cheese and pear", servings: 1, minutes: 2,
      ingredients: ["150 g cottage cheese, 2%", "1 medium pear"], steps: ["Slice pear over cottage cheese."], macros: m(210, 20, 4, 3) },
    { id: `${n}-dinner`, date: day(i), period: "dinner", title: i === 1 ? "Chicken and broccoli" : i === 4 ? "Miso salmon, greens, rice with a really long title that wraps onto two lines" : "Black bean and sweet potato tacos", servings: i === 1 ? 2 : 1, minutes: 25,
      rotation: i === 0,
      ingredients: [{ item: "300 g chicken breast, raw", swaps: ["300 g turkey breast"] }, "300 g broccoli florets", "15 ml soy sauce (1 tbsp)", "2 cloves garlic"],
      steps: ["Sear chicken 4 min per side, medium-high.", "Add broccoli and soy, cover 4 min.", "Rest 5 min and slice."], macros: m(460, 37, 16, 7),
      alternates: [{ title: "Turkey taco skillet", servings: 2, minutes: 20, ingredients: ["450 g ground turkey, 93% lean"], steps: ["Brown turkey 6 min."], macros: m(430, 31, 6, 5) }] },
  );
}
const week = { format: "recipe-box/week@1", week_of: day(0), targets: { calories: 1900, protein_g: 140, fat_g: 60, fiber_g: 30 },
  notes: "High protein week, light on prep.", meals,
  groceries: [
    { aisle: "Meat & seafood", item: "chicken breast", amount: "1.2 kg" },
    { aisle: "Produce", item: "broccoli florets", amount: "600 g" },
    { aisle: "Produce", item: "blueberries", amount: "525 g" },
    { aisle: "Dairy", item: "plain Greek yogurt, 2%", amount: "1.2 kg" },
    { aisle: "Pantry", item: "farro", amount: "420 g" },
  ] };
const raw = "Here's your week.\n```json\n" + JSON.stringify(week, null, 2) + "\n```";
const parsed = parseWeek(raw);
if (!parsed.ok) throw new Error("seed week invalid: " + parsed.errors.join("; "));
const weekId = await importWeek(parsed.week, raw);

const quiet = async (f: () => Promise<unknown>) => { try { return await f(); } catch (e) { if (!/static generation store|revalidat|Invariant/i.test(String(e))) throw e; } };
for (const r of [
  { title: "Lemon herb roast chicken", servings: 4, prepMinutes: 15, cookMinutes: 60, tags: ["dinner", "sunday"], mealPeriods: ["main"],
    ingredientLines: ["1 whole chicken (1.6 kg)", "1 lemon", "4 cloves garlic", "2 tbsp olive oil", "1 tsp kosher salt"], method: "Heat oven to 220C.\nRub chicken with oil, salt, lemon and garlic.\nRoast 60 min until 74C inside.\nRest 10 min." },
  { title: "Banana oat pancakes", servings: 2, prepMinutes: 5, cookMinutes: 10, tags: ["breakfast"], mealPeriods: ["breakfast"],
    ingredientLines: ["1 ripe banana", "2 large eggs", "40 g rolled oats", "1/2 tsp cinnamon"], method: "Blend everything.\nCook small rounds 2 min a side." },
  { title: "Spicy peanut noodles", servings: 2, prepMinutes: 10, cookMinutes: 10, tags: ["lunch", "quick"], mealPeriods: ["main", "snack"],
    ingredientLines: ["200 g soba noodles", "3 tbsp peanut butter", "2 tbsp soy sauce", "1 tbsp chili crisp", "1 cucumber"], method: "Boil noodles 5 min.\nWhisk sauce.\nToss." },
]) {
  await quiet(() => saveRecipe({ ...r, imageUrl: null, sourceUrl: null, sourceName: null, notes: null, nutrition: null, nutritionSource: null } as never));
}
console.log(`sandbox: seeded week ${weekId} and 3 recipes`);
process.exit(0);
