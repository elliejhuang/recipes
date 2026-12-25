/** Claude connector, second pass: the gaps the separate grader found (2026-12-24). */
import { execSync } from "node:child_process";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { reseed, sandboxQuery } from "./helpers";

const URL_ = `/api/mcp?token=${process.env.MCP_TOKEN ?? "sandbox-only-connector-key-000000"}`;
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
test.beforeEach(() => reseed());
test.afterAll(() => reseed());

async function send(request: APIRequestContext, data: unknown) {
  const res = await request.post(URL_, { data });
  expect(res.status()).toBe(200);
  return res.json();
}
const tool = (id: number, name: string, args: object = {}) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
async function save(request: APIRequestContext, plan: unknown, extra: object = {}) {
  const { result } = await send(request, tool(1, "save_week_plan", { plan, ...extra }));
  return { text: result.content[0].text as string, isError: Boolean(result.isError) };
}
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekOf = () => sql("select week_of from plan_weeks order by id desc limit 1");
const weeks = () => Number(sql("select count(*) from plan_weeks"));
const plan = (start: string, over: object = {}) => ({
  format: "recipe-box/week@1", week_of: start,
  meals: [{ id: "mon-dinner", date: start, period: "dinner", title: "Connector skillet", servings: 1, minutes: 10, ingredients: ["200 g halloumi"], steps: ["Cook."], macros: { calories: 400, protein_g: 30, carbs_g: 10, fat_g: 9, fiber_g: 4 }, ...over }],
  groceries: [{ aisle: "Dairy", item: "halloumi", amount: "200 g" }],
});

test("C7 this very week, unmarked, is refused without a yes, for the same week and the next", async ({ request }) => {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  execSync(`bash -c 'source tests/sandbox/env.sh && SANDBOX_TODAY=${today} npx tsx tests/sandbox/seed.mts'`, { stdio: "ignore" });
  for (const start of [weekOf(), addDays(weekOf(), 7)]) {
    const r = await save(request, plan(start));
    expect(r.isError, start).toBe(true);
    expect(r.text).toMatch(/under way/);
  }
  expect(weeks()).toBe(1);
  expect((await save(request, plan(weekOf()), { replace_current_week: true })).isError).toBe(false);
});

test("C8 a week to come with groceries ticked off is refused without a yes", async ({ request }) => {
  const later = addDays(new Date().toISOString().slice(0, 10), 30);
  expect((await save(request, plan(later))).isError).toBe(false);
  sql("update grocery_items set checked = true where name like 'halloumi%'");
  const r = await save(request, plan(later, { title: "Another skillet" }));
  expect(r.isError).toBe(true);
  expect(r.text).toMatch(/ticked/);
  expect(weeks()).toBe(2);
});

test("C9 the new plan's groceries replace Claude's old ones", async ({ request }) => {
  expect((await save(request, plan(addDays(weekOf(), 7)))).isError).toBe(false);
  expect(sql("select string_agg(name, '|') from grocery_items where detail is not null and list_id = (select grocery_list_id from plan_weeks order by id desc limit 1)")).toBe("halloumi, 200 g");
});

test("C10 when the database refuses a plan, Claude hears so without its inner workings, and the week is intact", async ({ request }) => {
  const next = addDays(weekOf(), 7);
  for (const over of [{ servings: 1e12 }, { minutes: 1e12 }, { title: "Bad\u0000title" }]) {
    const r = await save(request, plan(next, over));
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/not saved/i);
    expect(r.text).not.toMatch(/insert into|failed query|params/i);
  }
  expect(weeks()).toBe(1);
});

test("C11 a list isn't a plan, and reading right after saving in one request shows the new week", async ({ request }) => {
  const next = addDays(weekOf(), 7);
  expect((await save(request, [plan(next)])).isError).toBe(true);
  expect(weeks()).toBe(1);
  const replies = await send(request, [tool(1, "save_week_plan", { plan: plan(next) }), tool(2, "get_my_week")]);
  expect(JSON.parse(replies[1].result.content[0].text).week_of).toBe(next);
});
