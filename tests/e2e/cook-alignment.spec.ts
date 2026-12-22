// U18: cook mode's top bar lines up with the content edges. The close X sits top right and Ingredients is on
// page 2 of the pager, so: the title starts at the content's left edge, and the X icon's right inset matches it.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("U18 top bar lines up with the content edges", async ({ page }) => {
  await page.goto(`/cook/preview?${DS}`);
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  const talk = page.getByRole("group", { name: "Talk", exact: true });
  await expect(talk.getByText(/Ask anything/)).toBeVisible();
  const text = (await talk.getByText(/Ask anything/).boundingBox())!;
  expect(Math.abs(title.x - text.x)).toBeLessThanOrEqual(1); // left edges
  const icon = (await page.getByRole("link", { name: "Close voice mode" }).locator("svg").boundingBox())!;
  const viewport = page.viewportSize()!.width;
  expect(Math.abs(viewport - (icon.x + icon.width) - title.x)).toBeLessThanOrEqual(1); // right inset equals left inset
});
