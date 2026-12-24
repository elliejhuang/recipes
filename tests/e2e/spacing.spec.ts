// Spacing audit: shared spacing and the screens around adding a recipe.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

for (const path of ["/groceries?list=week&", "/recipes/1?", "/?"]) {
  test(`the offline notice isn't covered by the page on ${path}`, async ({ page, context }) => {
    await page.goto(`${path}${DS}`);
    await page.waitForLoadState("networkidle");
    await context.setOffline(true);
    const notice = page.getByText("Offline. Changes won't save.").or(page.getByText("Offline. Changes won’t save."));
    await expect(notice).toBeVisible();
    // Its bottom edge is what the page used to slide over.
    const onTop = await notice.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.bottom - 3) === el;
    });
    expect(onTop).toBe(true);
  });
}

test("Add a recipe leaves the same gap above the link and the text", async ({ page }) => {
  const gap = async (url: string, next: string) => {
    await page.goto(url);
    // The words are streamed in hidden first, so wait until they show.
    await expect(page.getByText("Paste a link and it")).toBeVisible();
    const intro = (await page.getByText("Paste a link and it").boundingBox())!;
    const below = (await page.locator(next).first().boundingBox())!;
    return below.y - (intro.y + intro.height);
  };
  expect(await gap(`/recipes/import?${DS}`, "main form")).toBe(24);
  expect(await gap(`/recipes/import?mode=text&${DS}`, "main p + textarea, main div.mt-6 > p")).toBe(24);
});
