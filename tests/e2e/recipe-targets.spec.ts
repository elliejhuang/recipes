// U13: the recipe page's bar and stepper controls are 44px targets.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

for (const name of ["Back", "Edit", "Fewer servings", "More servings"]) {
  test(`U13 ${name} is at least 44×44`, async ({ page }) => {
    await page.goto(`/recipes/1?${DS}`);
    const box = await page.getByRole("button", { name, exact: true }).first().boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  });
}
