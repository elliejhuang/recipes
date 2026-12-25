/** Claude connector (2026-12-24): read the week, save a plan, never quietly lose a week that's under way. */
import { expect, test, type APIRequestContext } from "@playwright/test";
import { reseed, sandboxQuery } from "./helpers";

const KEY = process.env.MCP_TOKEN ?? "sandbox-only-connector-key-000000";
const URL_ = `/api/mcp?token=${KEY}`;
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
test.beforeEach(() => reseed());

const rpc = (method: string, params: object = {}, id: number | null = 1) => ({ jsonrpc: "2.0", ...(id === null ? {} : { id }), method, params });
async function call(request: APIRequestContext, name: string, args: object = {}) {
  const res = await request.post(URL_, { data: rpc("tools/call", { name, arguments: args }) });
  expect(res.status()).toBe(200);
  const { result } = await res.json();
  return { text: result.content[0].text as string, isError: Boolean(result.isError) };
}
const dish = (id: string, date: string, title: string) => ({
  id, date, period: "dinner", title, servings: 1, minutes: 10,
  ingredients: [{ item: "200 g chicken breast" }], steps: ["Cook 5 min."],
  macros: { calories: 400, protein_g: 30, carbs_g: 10, fat_g: 9, fiber_g: 4 },
});
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekOf = () => sql("select week_of from plan_weeks order by id desc limit 1");
const plan = (start: string, title = "Connector skillet") => ({
  format: "recipe-box/week@1", week_of: start, targets: { calories: 1900, protein_g: 140, fat_g: 60, fiber_g: 30 }, notes: "From Claude.",
  meals: [dish("mon-dinner", start, title)], groceries: [{ aisle: "Meat", item: "chicken breast", amount: "200 g" }],
});
const weeks = () => Number(sql("select count(*) from plan_weeks"));

test("C1 no key or a wrong one is refused; the right one says what it can do", async ({ request }) => {
  for (const url of ["/api/mcp", "/api/mcp?token=nope"]) expect((await request.post(url, { data: rpc("tools/list") })).status()).toBe(401);
  expect((await request.get("/api/mcp")).status()).toBe(401);
  expect((await request.get(URL_)).status()).toBe(405);
  const init = await (await request.post(URL_, { data: rpc("initialize", { protocolVersion: "2025-06-18" }) })).json();
  expect(init.result.protocolVersion).toBe("2025-06-18");
  expect(init.result.capabilities.tools).toBeTruthy();
  expect((await request.post(URL_, { data: rpc("notifications/initialized", {}, null) })).status()).toBe(202);
  const list = await (await request.post(URL_, { data: rpc("tools/list") })).json();
  expect(list.result.tools.map((t: { name: string }) => t.name).sort()).toEqual(["get_my_week", "save_week_plan"]);
  expect((await (await request.post(URL_, { data: Buffer.from("{oops"), headers: { "content-type": "application/json" } })).json()).error.code).toBe(-32700);
});

test("C2 reading the week gives what was made, skipped and rated, the groceries, and how to write a plan", async ({ request }) => {
  const [made, skipped] = sql("select string_agg(id::text, ',') from (select id from plan_meals where status = 'queued' order by date, position limit 2) x").split(",");
  sql(`update plan_meals set status = 'done', rating = 2, note = 'too salty' where id = ${made}`);
  sql(`update plan_meals set status = 'skipped' where id = ${skipped}`);
  const before = sql("select count(*), max(id) from plan_meals");
  const { text, isError } = await call(request, "get_my_week");
  expect(isError).toBe(false);
  const week = JSON.parse(text);
  expect(week.week_of).toBe(weekOf());
  expect(week.made).toHaveLength(1);
  expect(week.made[0]).toMatchObject({ title: sql(`select title from plan_meals where id = ${made}`), rating: 2, note: "too salty" });
  expect(week.skipped_or_swapped.map((m: { title: string }) => m.title)).toEqual([sql(`select title from plan_meals where id = ${skipped}`)]);
  expect(week.still_to_make.length).toBe(Number(sql("select count(*) from plan_meals where status = 'queued'")));
  expect(week.recipes_i_dont_like).toHaveLength(1);
  expect(week.groceries.length).toBeGreaterThan(0);
  expect(week.how_to_write_the_plan).toContain("recipe-box/week@1");
  expect(week.not_included).toMatch(/leftovers/i);
  expect(sql("select count(*), max(id) from plan_meals"), "reading changes nothing").toBe(before);
});

test("C3 a saved plan shows up in the app, groceries too", async ({ request, page }) => {
  sql("update plan_meals set status = 'done' where status = 'queued'");
  const next = addDays(weekOf(), 7);
  const { text, isError } = await call(request, "save_week_plan", { plan: plan(next) });
  expect(isError, text).toBe(false);
  expect(JSON.parse(text)).toMatchObject({ saved: true, week_of: next, meals: 1, groceries: 1 });
  expect(weekOf()).toBe(next);
  await page.goto("/");
  await expect(page.getByText("Connector skillet").first()).toBeVisible();
  await page.goto("/groceries?list=week");
  // Each item is a text box, so its name is a value, not page text.
  await expect.poll(() => page.locator("input, textarea").evaluateAll((all) => all.map((i) => (i as HTMLInputElement).value).join("|"))).toMatch(/chicken breast/i);
});

test("C4 a week with marks is never replaced quietly, only when told to", async ({ request }) => {
  sql("update plan_meals set status = 'done', rating = 5 where id = (select min(id) from plan_meals where status = 'queued')");
  const same = plan(weekOf());
  const list = sql("select grocery_list_id from plan_weeks order by id desc limit 1");
  const no = await call(request, "save_week_plan", { plan: same });
  expect(no.isError).toBe(true);
  expect(no.text).toMatch(/ask/i);
  expect(weeks()).toBe(1);
  expect(sql(`select count(*) from grocery_lists where id = ${list}`)).toBe("1");
  for (const odd of ["true", 1]) expect((await call(request, "save_week_plan", { plan: same, replace_current_week: odd })).isError, "only a real true counts").toBe(true);
  expect((await call(request, "save_week_plan", { plan: same, replace_current_week: true })).isError).toBe(false);
  expect(weeks()).toBe(2);
});

test("C5 sending the same plan again, even at the same moment, saves it once and keeps the marks", async ({ request }) => {
  sql("update plan_meals set status = 'done' where status = 'queued'");
  const p = plan(addDays(weekOf(), 7));
  const both = await Promise.all([call(request, "save_week_plan", { plan: p }), call(request, "save_week_plan", { plan: p })]);
  for (const r of both) expect(r.isError, r.text).toBe(false);
  expect(weeks()).toBe(2);
  sql("update plan_meals set status = 'done', rating = 5 where title = 'Connector skillet'");
  const again = await call(request, "save_week_plan", { plan: "Here you go\n```json\n" + JSON.stringify(p) + "\n```", replace_current_week: true });
  expect(again.isError).toBe(false);
  expect(JSON.parse(again.text).already_saved).toBe(true);
  expect(weeks()).toBe(2);
  expect(sql("select status, rating from plan_meals where title = 'Connector skillet'")).toMatch(/done.*5/);
});

test("C6 a broken plan is explained and nothing is saved", async ({ request }) => {
  const bad = plan(weekOf()) as { meals: { macros: { calories?: number } }[] };
  delete bad.meals[0].macros.calories;
  const r = await call(request, "save_week_plan", { plan: bad });
  expect(r.isError).toBe(true);
  expect(r.text).toContain("Connector skillet");
  expect((await call(request, "save_week_plan", {})).isError).toBe(true);
  expect(weeks()).toBe(1);
});
