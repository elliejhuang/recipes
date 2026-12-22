import { expect, test } from "@playwright/test";
import { DS, watchErrors } from "./helpers";

const ROUTES = ["/", "/?view=recipes", "/recipes/1", "/recipes/new", "/recipes/import", "/groceries", "/plan/import", "/cook/1", "/cook/preview", "/deck-preview", "/groceries/preview"];

for (const route of ROUTES) {
  test(`loads ${route} with no errors`, async ({ page }) => {
    const errors = watchErrors(page);
    const res = await page.goto(`${route}${route.includes("?") ? "&" : "?"}${DS}`);
    expect(res?.status(), "HTTP status").toBeLessThan(400);
    await page.waitForLoadState("networkidle");
    expect(errors).toEqual([]);
    // Nothing should overflow sideways on a phone.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "horizontal overflow px").toBeLessThanOrEqual(0);
  });
}
