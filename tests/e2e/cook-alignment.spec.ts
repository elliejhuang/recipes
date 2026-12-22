// U18: cook mode's close button lines up with the content's left edge.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("U18 close button aligns with the ingredients heading", async ({ page }) => {
  await page.goto(`/cook/preview?${DS}`);
  const close = await page.getByRole("link", { name: "Close voice mode" }).boundingBox();
  const heading = await page.getByRole("heading", { name: "Ingredients" }).boundingBox();
  expect(Math.abs(close!.x - heading!.x)).toBeLessThanOrEqual(1);
});
