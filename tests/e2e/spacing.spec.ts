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

for (const path of ["/?", "/groceries?list=week&"]) {
  test(`the page ends clear of the tab bar, once, on ${path}`, async ({ page }) => {
    await page.goto(`${path}${DS}`);
    const bar = page.locator("[data-tab-bar] > div > div");
    await expect(bar).toBeVisible();
    await expect(page.locator("main article, main [data-ground] > .bg-white").last()).toBeVisible();
    // The room under the last item, less what the tab bar stands in.
    const room = await page.evaluate(() => {
      const bar = document.querySelector("[data-tab-bar] > div > div")!.getBoundingClientRect();
      const pads = (el: Element | null): number => (el && el !== document.body ? parseFloat(getComputedStyle(el).paddingBottom) + parseFloat(getComputedStyle(el).marginBottom) + pads(el.parentElement) : 0);
      const last = [...document.querySelectorAll("main article, main [data-ground] > .bg-white")].at(-1)!;
      return pads(last.parentElement) - (innerHeight - bar.top);
    });
    expect(room).toBeGreaterThanOrEqual(24);
    expect(room).toBeLessThanOrEqual(48);
  });
}

test("a page without the tab bar doesn't leave room for one", async ({ page }) => {
  await page.goto(`/plan/import?${DS}`);
  await expect(page.locator("main")).toHaveCSS("padding-bottom", "32px");
});

test("page titles share one style", async ({ page }) => {
  for (const path of ["/?", "/plan/import?", "/recipes/1?", "/recipes/import?"]) {
    await page.goto(`${path}${DS}`);
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toHaveCSS("font-size", "28px");
    await expect(h1).toHaveCSS("font-weight", "500");
  }
});

test("the How did it go? sheet uses the app's 20px side margin", async ({ page }) => {
  await page.goto(`/deck-preview?cooked=1&${DS}`);
  const box = (await page.getByRole("textbox", { name: "Note" }).boundingBox())!;
  const sheet = (await page.getByRole("dialog").first().boundingBox())!;
  // 20px inside the sheet's 1px border.
  expect(Math.round(box.x - sheet.x)).toBe(21);
});
