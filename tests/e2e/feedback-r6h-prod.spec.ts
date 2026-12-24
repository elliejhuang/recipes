/** Round 6h on a built app: a saved copy shown because the wifi hangs says so. Runs when PROD_URL points at a local `next start`. */
import { expect, test } from "@playwright/test";
import { sandboxQuery as sql } from "./helpers";

const U = process.env.PROD_URL ?? "";
test.skip(!U, "needs a built app (PROD_URL)");
test.use({ serviceWorkers: "allow" });

test("slow wifi: the saved copy says it is one, and Refresh gets the real page", async ({ page, context }) => {
  test.setTimeout(60_000);
  const id = sql("select id from plan_meals where status = 'queued' order by date, position limit 1");
  const url = `${U}/cook/${id}`;
  await page.goto(`${U}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto(url);
  await expect.poll(() => page.evaluate(async (i) => (await (await caches.open("pages-1")).keys()).some((r) => r.url.endsWith(`/cook/${i}`)), id), { timeout: 15_000 }).toBe(true);
  const notice = page.getByRole("status").filter({ hasText: "Slow connection" });
  await expect(notice).toHaveCount(0);
  await context.route(`**/cook/${id}**`, () => {}); // never answered
  await page.goto(url, { timeout: 20_000 });
  await expect(notice).toBeVisible();
  await context.unroute(`**/cook/${id}**`);
  await notice.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("button", { name: "Show Steps page" })).toBeVisible();
  await expect(notice).toHaveCount(0);
});
