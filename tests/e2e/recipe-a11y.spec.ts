// U10–U12: recipe page tap targets, contrast, and one ease-out curve.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

const MUTED = "rgb(134, 134, 139)";
const FAINT = "rgb(174, 174, 178)";

test("U10 ingredient option pills are at least 44px tall", async ({ page }) => {
  await page.goto(`/recipes/1?${DS}`);
  const pills = page.locator('section[aria-label="Ingredients"] button[aria-pressed], section[aria-label="Ingredients"] button[aria-label^="Add an option"]');
  // The page streams in behind the loading outline: measure only once it is shown.
  await expect(pills.first()).toBeVisible();
  expect(await pills.count()).toBeGreaterThan(0);
  for (const b of await pills.all()) {
    const box = await b.boundingBox();
    expect(box!.height, await b.innerText()).toBeGreaterThanOrEqual(44);
  }
});

test("U11 recipe page text is never muted/faint grey on white (AA)", async ({ page }) => {
  await page.goto(`/recipes/1?${DS}`);
  const low = await page.locator("article").evaluate((root, bad) => {
    const out: string[] = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = walk.currentNode.textContent?.trim();
      const el = walk.currentNode.parentElement!;
      if (!t || el.closest("[aria-hidden=true]") || el.closest("textarea,input")) continue;
      const s = getComputedStyle(el);
      if (bad.includes(s.color) && parseFloat(s.opacity) !== 0) out.push(`${t} (${s.color})`);
    }
    return out;
  }, [MUTED, FAINT]);
  expect(low).toEqual([]);
});

test("U12 transitions use an ease-out curve, not the material default", async ({ page }) => {
  await page.goto(`/recipes/1?${DS}`);
  const curves = await page.locator("article").evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("*")]
      .map((el) => getComputedStyle(el))
      .filter((s) => s.transitionDuration.split(",").some((d) => parseFloat(d) > 0))
      .map((s) => s.transitionTimingFunction),
  );
  expect(curves.length).toBeGreaterThan(0);
  expect(curves.filter((c) => c.includes("0.4, 0, 0.2, 1"))).toEqual([]);
});
