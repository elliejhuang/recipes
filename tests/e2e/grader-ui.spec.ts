// Grader: regressions found while verifying the U1–U14 fixes.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

// U10 made option pills inline-flex, which drops text-overflow: ellipsis on the
// pill itself: a long option name was hard-clipped mid-letter instead of "…".
test("grader U10: a long option name still ends in an ellipsis", async ({ page }) => {
  await page.goto(`/recipes/1?${DS}`);
  const pill = page.locator('section[aria-label="Ingredients"] button[aria-pressed]').first();
  await expect(pill).toBeVisible();
  const clip = await pill.evaluate((b) => {
    const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent!.trim()) last = n as Text;
    last!.data = "extra-virgin cold-pressed Sicilian olive oil from the good shop downtown";
    // The box that actually clips the text must be a block that ellipsizes.
    for (let el: HTMLElement | null = last!.parentElement; el; el = el === b ? null : el.parentElement) {
      if (el.scrollWidth > el.clientWidth) {
        const cs = getComputedStyle(el);
        return { display: cs.display, textOverflow: cs.textOverflow };
      }
    }
    return null;
  });
  expect(clip, "the long name should overflow something").not.toBeNull();
  expect(clip!.textOverflow).toBe("ellipsis");
  expect(clip!.display).not.toMatch(/flex/);
});
