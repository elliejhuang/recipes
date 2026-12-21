// U16: the calories summary that opens "Calories by ingredient" is a 44px target.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("U16 calories summary button is at least 44px tall", async ({ page }) => {
  await page.goto(`/recipes/1?${DS}`);
  const box = await page.getByRole("button", { name: "Calories by ingredient" }).boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});
