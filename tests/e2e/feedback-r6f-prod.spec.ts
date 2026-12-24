/**
 * Round 6f, the half that only exists in a built app: a saved copy for when the kitchen wifi drops, and something to look at
 * while a screen loads. Runs when PROD_URL points at a local `next start` on the sandbox database; skipped otherwise.
 */
import { expect, test } from "@playwright/test";
import { sandboxQuery as sql } from "./helpers";

const U = process.env.PROD_URL ?? "";
test.skip(!U, "needs a built app (PROD_URL)");
test.use({ serviceWorkers: "allow" });

const saved = (path: string) => `(async () => { const c = await caches.open("pages-1"); return (await c.keys()).some((r) => r.url.endsWith(${JSON.stringify("PATH")}.replace("PATH", ${JSON.stringify(path)}))); })()`;

test("a recipe being cooked still opens with the wifi off, and says so", async ({ page, context }) => {
  const id = sql("select id from plan_meals where status = 'queued' order by date, position limit 1");
  await page.goto(`${U}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto(`${U}/cook/${id}`);
  await expect.poll(() => page.evaluate(saved(`/cook/${id}`)), { timeout: 15_000 }).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Show Steps page" })).toBeVisible();
  await expect(page.getByText(/Offline/)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(/Offline/)).toHaveCount(0);
});
test("online, the page is always the fresh one", async ({ page }) => {
  await page.goto(`${U}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(saved("/")), { timeout: 15_000 }).toBe(true);
  const [id, was] = sql("select id, title from plan_meals where status = 'queued' order by date, position limit 1").split("|");
  sql(`update plan_meals set title = 'Fresh from the kitchen' where id = ${id}`);
  await page.reload();
  await expect(page.getByText("Fresh from the kitchen").first()).toBeVisible();
  sql(`update plan_meals set title = '${was.replace(/'/g, "''")}' where id = ${id}`);
});
test("the first thing sent is a loading outline, not a blank page", async ({ request }) => {
  const html = await (await request.get(`${U}/`)).text();
  const outline = html.indexOf(">Loading<");
  expect(outline).toBeGreaterThan(-1);
  expect(outline).toBeLessThan(html.indexOf("Made it"));
});
