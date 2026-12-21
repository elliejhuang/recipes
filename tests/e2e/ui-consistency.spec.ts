// U2–U5: one back control, one page-title style, readable helper text.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("U2 Add a recipe has a back control like the other pages", async ({ page }) => {
  await page.goto(`/recipes/import?${DS}`);
  const back = page.getByRole("link", { name: /^Back/ });
  await expect(back).toBeVisible();
  await expect(back.locator("svg.lucide-chevron-left")).toHaveCount(1);
  const box = await back.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
});

test("U3 Add a recipe title matches the other page titles", async ({ page }) => {
  await page.goto(`/recipes/import?${DS}`);
  const h1 = page.getByRole("heading", { level: 1 });
  await expect(h1).toHaveCSS("font-size", "28px");
  await expect(h1).toHaveCSS("font-weight", "500");
});

test("U4 Add a recipe helper text meets AA contrast (secondary, not muted/faint)", async ({ page }) => {
  await page.goto(`/recipes/import?mode=text&${DS}`);
  for (const p of await page.locator("main p").all()) {
    const c = await p.evaluate((el) => getComputedStyle(el).color);
    expect(["rgb(134, 134, 139)", "rgb(174, 174, 178)"], `low-contrast text: ${await p.innerText()}`).not.toContain(c);
  }
});

test("U5 pasted-text box uses the app's sans face, not monospace", async ({ page }) => {
  await page.goto(`/recipes/import?mode=text&${DS}`);
  const ff = await page.locator("textarea").evaluate((el) => getComputedStyle(el).fontFamily);
  expect(ff.toLowerCase()).not.toMatch(/mono/);
});

test("U6 the recipe page back button is the same chevron", async ({ page }) => {
  await page.goto(`/recipes/1?${DS}`);
  const back = page.getByRole("button", { name: "Back" }).first();
  await expect(back.locator("svg.lucide-chevron-left")).toHaveCount(1);
});
