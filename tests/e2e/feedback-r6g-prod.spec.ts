/** Round 6g on a built app: wifi that is connected but dead. Runs when PROD_URL points at a local `next start`. */
import { expect, test } from "@playwright/test";
import { sandboxQuery as sql } from "./helpers";

const U = process.env.PROD_URL ?? "";
test.skip(!U, "needs a built app (PROD_URL)");
test.use({ serviceWorkers: "allow" });

test("when the wifi hangs, the saved copy opens, however voice mode was entered", async ({ page, context }) => {
  const id = sql("select id from plan_meals where status = 'queued' order by date, position limit 1");
  await page.goto(`${U}/`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto(`${U}/cook/${id}`);
  await expect.poll(() => page.evaluate(async (i) => (await (await caches.open("pages-1")).keys()).some((r) => r.url.endsWith(`/cook/${i}`)), id), { timeout: 15_000 }).toBe(true);
  let hung = 0;
  await context.route(`**/cook/${id}**`, () => void hung++); // never answered
  await page.goto(`${U}/cook/${id}?listen=1`, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Show Steps page" })).toBeVisible();
  expect(hung).toBeGreaterThan(0);
});
